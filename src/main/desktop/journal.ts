import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Entry,dateKey,dateOf,normalize,labels,Work} from '../../shared/activities';
import {createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {ZipFile} from 'yazl';

function valid(day:string){
  if(!/^\d{4}-\d\d-\d\d$/.test(day)||dateKey(dateOf(day))!==day)throw Error('日期无效');
}
type Raw={id:string;day:string;at:number;brand:number;title:Uint8Array};
export class Journal {
  db:DatabaseSync;
  names=new Map<string,Work>();
  private origin='';
  constructor(root:string,private encrypt:(s:string)=>Buffer,private decrypt:(b:Buffer)=>string){
    this.db=new DatabaseSync(path.join(root,'reports.sqlite'));
    this.db.exec(`PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, day TEXT, at INTEGER, title BLOB, brand INTEGER, pos INTEGER);
      CREATE INDEX IF NOT EXISTS report_days ON reports(day,pos);
      CREATE TABLE IF NOT EXISTS catalog(origin TEXT PRIMARY KEY, names BLOB);
      CREATE TABLE IF NOT EXISTS reminders(day TEXT PRIMARY KEY);`);
  }
  catalog(origin:string,works?:Work[]){
    if(this.origin===origin&&!works)return;
    this.origin=origin;this.names.clear();
    if(!works){
      const r=this.db.prepare('SELECT names FROM catalog WHERE origin=?').get(origin);
      if(r)try{this.names=new Map(JSON.parse(this.decrypt(Buffer.from(r.names as Uint8Array))));}catch{this.origin='';}
      return;
    }
    for(const work of works){
      const key=normalize(work.title);
      if(key&&(!this.names.has(key)||work.cover&&!this.names.get(key)?.cover))this.names.set(key,work);
    }
    this.db.prepare('INSERT OR REPLACE INTO catalog VALUES (?,?)').run(origin,this.encrypt(JSON.stringify([...this.names])));
  }
  match(text:string){return this.names.get(normalize(text));}
  rows(start:string,end:string){
    valid(start);valid(end);
    return (this.db.prepare('SELECT id,day,at,title,brand FROM reports WHERE day BETWEEN ? AND ? ORDER BY day,pos,rowid').all(start,end) as unknown as Raw[])
      .map(r=>({...r,title:this.decrypt(Buffer.from(r.title))}));
  }
  put({id,day,title,brand}:Partial<Entry>){
    if(!day)throw Error('请选择日期');
    valid(day);
    if(typeof title!=='string'||!title.trim()||title.trim().length>1000||/[\r\n]/.test(title.trim()))throw Error('请输入单行工作内容');
    if(typeof brand!=='number'||!Number.isInteger(brand)||brand< -1||brand>=labels.length)throw Error('平台无效');
    const prev=id?this.db.prepare('SELECT * FROM reports WHERE id=?').get(id):undefined;
    if(id&&!prev)throw Error('该记录已被移除');
    const entry={id:id||randomUUID(),title:title.trim(),day,brand,at:Number(prev?.at??Date.now())};
    const pos=prev?.day===day?Number(prev.pos):Number(this.db.prepare('SELECT coalesce(max(pos),0)+1 AS n FROM reports WHERE day=?').get(day)!.n);
    this.db.prepare('INSERT OR REPLACE INTO reports VALUES (?,?,?,?,?,?)').run(entry.id,day,entry.at,this.encrypt(entry.title),brand,pos);
    return entry;
  }
  reorder(day:string,ids:string[]){
    const before=this.rows(day,day);
    const keys=new Set(ids);
    if(before.length!==ids.length||before.some(r=>!keys.has(r.id)))throw Error('记录已变化，请刷新');
    const update=this.db.prepare('UPDATE reports SET pos=? WHERE id=? AND day=?');
    this.db.exec('BEGIN');
    try{ids.forEach((id,i)=>update.run(i,id,day));this.db.exec('COMMIT');}
    catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  remove(id:string){this.db.prepare('DELETE FROM reports WHERE id=?').run(id);}
  clear(day:string){valid(day);this.db.prepare('DELETE FROM reports WHERE day=?').run(day);}
  remindOnce(day:string){return this.db.prepare('INSERT OR IGNORE INTO reminders VALUES (?)').run(day).changes>0;}
}

export async function workbook(file:string,rows:Entry[]){
  const zip=new ZipFile();
  const xml=(name:string,body:string)=>zip.addBuffer(Buffer.from('<?xml version="1.0" encoding="UTF-8"?>'+body),name);
  const ns='http://schemas.openxmlformats.org/';
  const main=ns+'spreadsheetml/2006/main', rel=ns+'officeDocument/2006/relationships';
  xml('[Content_Types].xml',`<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
  function link(name:string,kind:string,target:string){
    xml(name,`<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${kind}" Target="${target}"/></Relationships>`);
  }
  link('_rels/.rels','officeDocument','xl/workbook.xml');
  link('xl/_rels/workbook.xml.rels','worksheet','worksheets/sheet1.xml');
  xml('xl/workbook.xml',`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="工作日报" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  const data=[['日期','时间','工作内容','平台'],...rows.map(r=>[r.day,new Date(r.at).toTimeString().slice(0,5),r.title,labels[r.brand]||'其他'])];
  const body=data.map(row=>'<row>'+row.map(x=>'<c t="inlineStr"><is><t>'+x.replace(/[\u0000-\u001f]/g,' ').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')+'</t></is></c>').join('')+'</row>').join('');
  xml('xl/worksheets/sheet1.xml',`<worksheet xmlns="${main}"><cols><col min="1" max="2" width="16" customWidth="1"/><col min="3" max="4" width="40" customWidth="1"/></cols><sheetData>${body}</sheetData></worksheet>`);
  const done=pipeline(zip.outputStream,createWriteStream(file));zip.end();await done;
}
