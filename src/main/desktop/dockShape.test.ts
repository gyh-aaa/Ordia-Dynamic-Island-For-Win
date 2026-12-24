import {describe,it,expect} from 'vitest';
import {dockActivity,dockFrame,dockOutline} from '../../shared/dockShape';

describe('吸顶连续轮廓和紧凑任务',()=>{
  it('keeps both edges and the satellite aligned at fractional DPI, including odd windows',()=>{
    for(const scale of [1,1.25,1.5,1.75,2])for(const viewport of [551,564]){
      for(const sub of [0,37.49,76]){
        const {w,h,span,left:x}=dockFrame(viewport,273.413,55.618,sub,scale);
        for(const n of [x,x+w,x+w+span-h,x+w+span,h])expect(n*scale).toBeCloseTo(Math.round(n*scale),6);
        expect(Math.abs(x+(w+span)/2-viewport/2)).toBeLessThanOrEqual(.501/scale);
      }
    }
  });
  it('uses one closed path with no crossing corners during collapse or lift',()=>{
    for(const [w,h,bend] of [[92,5,4],[128,28,16],[198,42,18],[278,56,24],[52,52,25],[485,525,31],[93,3,16]]){
      for(const lift of [0,.2,.6,1]){
        const {path,r,cap}=dockOutline(w,h,bend,lift);
        expect(path.match(/[MZ]/g)).toEqual(['M','Z']);
        expect(path.match(/C/g)).toHaveLength(4);
        expect(path).not.toMatch(/NaN|Infinity/);
        expect(r+cap).toBeLessThanOrEqual(h);
        if(!lift)expect(cap).toBe(0);
      }
    }
    expect(dockOutline(278,56,24,0).path).toMatch(/^M -[\d.]+ -1 V 0/);
    expect(dockOutline(500,535,30,1).cap).toBe(30);
  });
  it('keeps live task and media compact under manual or automatic zoom',()=>{
    expect(dockActivity(1,false)).toEqual({width:278,height:56,radius:24,unit:1});
    expect(dockActivity(1,true)).toEqual({width:198,height:42,radius:18,unit:1});
    for(const factor of [.64,.82,1,1.32,1.55]){
      const c=dockActivity(factor,true);
      expect(c.height).toBeLessThanOrEqual(46);
      expect(c.width).toBeLessThan(dockActivity(factor,false).width);
      expect(dockActivity(factor,true,true)).toEqual(c);
    }
  });
});
