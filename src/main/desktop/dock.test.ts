import {it,expect} from 'vitest';
import {chooseScene,desktopDefaults,dockClock,metrics} from '../../shared/desktop';

const p={...desktopDefaults,seconds:true};
const browser={maximized:true,browser:true,crowded:true};
it('uses compact clocks only for maximized windows on the relevant display',()=>{
  expect(chooseScene(p)).toBe('desktop');
  expect(chooseScene(p,{...browser,maximized:false})).toBe('desktop');
  expect(chooseScene(p,{...browser,browser:false})).toBe('compact');
  expect(chooseScene(p,{...browser,crowded:false})).toBe('compact');
  expect(chooseScene(p,browser)).toBe('strip');
  expect(chooseScene({...p,dock:false},browser)).toBe('desktop');
});
it('respects explicit browser choices and never changes the desktop seconds setting',()=>{
  expect(chooseScene({...p,browserMode:'clock'},browser)).toBe('compact');
  expect(chooseScene({...p,browserMode:'strip'},{...browser,crowded:false})).toBe('strip');
  expect(dockClock(1,p,'compact').seconds).toBe(false);
  expect(dockClock(1,p,'desktop').seconds).toBe(true);
  expect(dockClock(1,{...p,seconds:false},'desktop').seconds).toBe(false);
});
it('keeps the title-bar clock between 28 and 32 logical pixels at all supported scales',()=>{
  for(const width of [1024,1366,1920,2560,3840])for(const scale of [80,100,130]){
    const f=metrics(width,width*9/16,scale).factor;
    const clock=dockClock(f,p,'compact');
    expect(clock.height).toBeGreaterThanOrEqual(28);
    expect(clock.height).toBeLessThanOrEqual(32);
    expect(clock.width).toBeLessThan(metrics(width,width*9/16,scale).panel);
  }
});
