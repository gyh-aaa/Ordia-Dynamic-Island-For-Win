import {afterEach,beforeEach,expect,it} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {Feedback,canAlert,reviewNotice} from './feedback';
import {desktopDefaults} from '../../shared/desktop';
import type {Group,Platform} from '../../shared/types';
let db:DatabaseSync,feed:Feedback;
function start(){
  feed=new Feedback(db,s=>Buffer.from(s),b=>b.toString());
  feed.use('https://one');
}
beforeEach(()=>{db=new DatabaseSync(':memory:');start();});
afterEach(()=>db.close());
const g=(open:number,resolved:number,platform:Platform='vivo',taskId='a'):Group=>({
  taskId,platform,title:'同名作品',components:[],items:[],versionKey:'1',pendingCount:24,
  feedbackSummary:{open,resolved,total:open+resolved}
});
const sync=(...groups:Group[])=>feed.accept({schema:'canvas-test-web-v1',groups,producers:[]}).changes;
it('silently establishes a baseline, including newly observed platforms',()=>{
  expect(sync(g(3,0),g(0,4,'honor'))).toEqual([]);
  expect(feed.rows()).toHaveLength(1);
  expect(feed.status).toMatchObject({waiting:0,unread:0});
  expect(sync(g(3,0),g(0,9,'oppo'))).toEqual([]);
});
it('counts new resolutions despite concurrent additions, with no replay after restart',()=>{
  sync(g(4,0));expect(sync(g(4,1))[0]).toMatchObject({open:4,count:1});
  const id=feed.rows()[0].id;
  start();expect(sync(g(4,1))).toEqual([]);
  feed.change('readAll');expect(feed.status.unread).toBe(0);
  expect(sync(g(0,5))[0]).toMatchObject({id,count:4,open:0});
  expect(feed.rows()[0]).toMatchObject({count:5,unread:true});
  expect(feed.status.waiting).toBe(1);
  feed.change('done',id);start();
  expect(sync(g(0,5))).toEqual([]);expect(feed.status.waiting).toBe(0);
  expect(feed.rows()[0].doneAt).toBeTruthy();
  sync(g(1,4));expect(sync(g(0,5))[0].count).toBe(1);
  feed.change('clear');expect(feed.rows()).toHaveLength(1);
  expect(()=>feed.change('done',id)).toThrow();
});
it('does not interpret disappearing rows, invalid counts or a smaller open count as solved',()=>{
  sync(g(2,0));expect(sync()).toEqual([]);expect(feed.rows()[0].missing).toBe(true);
  expect(()=>sync(g(-1,3))).toThrow();
  expect(sync(g(1,0))).toEqual([]);
  expect(sync(g(0,1))).toHaveLength(1);
  expect(sync(g(1,0))).toEqual([]);expect(feed.status.waiting).toBe(0);
});
it('preserves open issues when partial resolutions are marked retested',()=>{
  sync(g(2,0));const [first]=sync(g(1,1));feed.change('done',first.id);
  expect(feed.rows().some(r=>r.open===1&&!r.doneAt&&!r.count)).toBe(true);
  expect(sync(g(0,2))[0].id).not.toBe(first.id);
  expect(feed.rows()).toHaveLength(2);
});
it('combines platform changes without losing work identity and isolates workbenches',()=>{
  sync(g(2,0),g(1,0,'oppo'),g(4,0,'vivo','b'));
  const updates=sync(g(1,1),g(0,1,'oppo'),g(0,4,'vivo','b'));
  expect(reviewNotice(updates,false)).toMatchObject({works:2,count:6});
  expect(reviewNotice(updates,true)).toMatchObject({works:2,count:5});
  feed.use('https://two');expect(feed.rows()).toEqual([]);
  expect(sync(g(0,4))).toHaveLength(0);
  feed.use('https://one');expect(feed.status.unread).toBe(3);
});
it('ignores obsolete snapshots, retains last state and respects quiet hours',()=>{
  const data={groups:[g(1,0)],schema:'canvas-test-web-v1',producers:[]};
  feed.accept({...data,generatedAt:'2026-12-23T01:00:00Z'});
  expect(()=>feed.accept({...data,groups:[g(0,1)],generatedAt:'2026-12-22T01:00:00Z'})).toThrow();
  expect(feed.status.waiting).toBe(0);
  const now=new Date('2026-12-22T23:00:00');
  expect(canAlert({...desktopDefaults,dnd:true},now)).toBe(false);
  expect(canAlert({...desktopDefaults,muteUntil:+now+500},now)).toBe(false);
  expect(canAlert({...desktopDefaults,feedbackAlerts:false},now)).toBe(false);
  expect(canAlert(desktopDefaults,now)).toBe(true);
})
