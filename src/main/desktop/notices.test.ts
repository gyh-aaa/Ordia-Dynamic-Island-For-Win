import {describe,it,expect} from 'vitest';
import {desktopDefaults as p,insideIsland,metrics,dockClock,chooseScene} from '../../shared/desktop';
import {FlashGroups,chatMuted,fresh,insertNotice,remember,stamp,category,type Card} from '../../shared/notices';
const chat=stamp({kind:'chat',app:'企业微信'},100);
const wx=stamp({kind:'chat',app:'微信'},101);
const choose=stamp({kind:'choose',work:{title:'示例'}},102);
const task=(key:string,status:string,at=103)=>stamp({kind:'result',job:{
  key,status,upload:false,title:'下载示例',stage:'',platform:'vivo',progress:0,speed:0,overall:0,count:1,folder:false
}},at);
describe('5.3 消息',()=>{
  it('groups continuous flashes using the last signal, independently per app',()=>{
    const g=new FlashGroups();
    expect([0,1000,4000,7200,11200].map(t=>g.accept('微信',t))).toEqual([true,false,false,false,true]);
    expect(g.accept('企业微信',11250)).toBe(true);
    g.clear('微信');expect(g.accept('微信',11300)).toBe(true);
  });
  it('updates in place and holds current action',()=>{
    const newChat={...chat,at:200};
    expect(insertNotice([chat,wx],newChat)).toEqual([newChat,wx]);
    const failed=task('a','failed');
    expect(insertNotice([choose,wx],failed)).toEqual([choose,failed,wx]);
    expect(insertNotice([chat],failed,true)).toEqual([chat,failed]);
    expect(insertNotice([chat],failed)).toEqual([failed,chat]);
    expect(insertNotice([wx],task('a','done'))[0]).toBe(wx);
  });
  it('does not retain clipboard text, demos or duplicate job states',()=>{
    const job=task('1','done');
    expect(remember([chat],choose)).toEqual([chat]);
    expect(remember([],stamp({kind:'chat',app:'微信',demo:true}))).toEqual([]);
    expect(remember([task('1','failed')],job)).toEqual([job]);
    expect(category(job)).toBe('下载');
    expect(category(wx)).toBe('微信');
  });
  it('bounds pending queue and session history, expires stale banners',()=>{
    let q:Card[]=[],history:Card[]=[];
    for(let i=0;i<65;i++){const n=task(String(i),'done',i);q=insertNotice(q,n);history=remember(history,n);}
    expect(q.length).toBe(12);expect(history.length).toBe(50);
    expect(fresh(chat,10099)).toBe(true);expect(fresh(chat,10100)).toBe(false);
    expect(insertNotice([chat],task('late','done',11000))).toHaveLength(1);
  });
  it('honors overnight silence and disabled sources',()=>{
    expect(chatMuted({...p,dnd:true},'企业微信',new Date(2026,11,1,0,30))).toBe(true);
    expect(chatMuted({...p,wechat:false},'微信')).toBe(true);
  });
});
describe('5.3 屏幕适配',()=>{
  it('keeps the gap and transparent corners clickable underneath',()=>{
    const h={width:210,height:62,radius:25,docked:true,sub:80};
    expect(insideIsland(h,219,30)).toBe(false);
    expect(insideIsland(h,230,2)).toBe(true);
    expect(insideIsland({...h,docked:false},230,2)).toBe(false);
    expect(insideIsland(h,2,61)).toBe(false);
    expect(insideIsland(h,2,0)).toBe(true);
    expect(insideIsland({...h,height:32,radius:21},1,19)).toBe(false);
    expect(insideIsland({...h,height:32,radius:21},1,10)).toBe(true);
  });
  it('fits the low-profile desktop clock without changing compact and seconds preferences',()=>{
    const clock=dockClock(1,p,'desktop');
    expect(clock.height).toBe(32);
    expect(clock.width).toBeLessThan(170);
    expect(dockClock(1,p,'compact').width).toBeLessThan(clock.width);
    expect(dockClock(1,{...p,side:'count',twelve:true},'desktop').width).toBeGreaterThan(clock.width);
  });
  it('limits scaling across work areas and offers a fixed base size',()=>{
    for(const [w,h] of [[1366,728],[1920,1032],[1080,1872],[3840,2100],[390,720]]){
      for(const scale of [80,100,125,130]){
        const m=metrics(w,h,scale);
        expect(m.panel).toBeLessThan(w);
        expect(dockClock(m.factor,p,'desktop').width).toBeLessThan(m.panel);
      }
    }
    expect(metrics(1366,728,100,false).factor).toBe(1);
    expect(chooseScene({...p,compactApps:false},{browser:false,maximized:true,crowded:false})).toBe('desktop');
  });
});
