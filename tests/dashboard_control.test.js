'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function ui() {
  const elements=new Map(), sent=[], controls=[];
  const element=()=>({textContent:'',value:'',style:{},classList:{toggle(){},contains(){return false;}},
    setAttribute(){},querySelectorAll(){return controls;},remove(){},parentElement:null});
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const body=element(),root=get('aerodry-stitch-app');root.parentElement=body;
  controls.push(element());
  let receive;
  const scope={send:m=>sent.push(m),$watch:(key,callback)=>{receive=callback;},$on(){}};
  const context={scope,document:{body,getElementById:get},window:{confirm:()=>false},
    localStorage:{getItem(){return null;},setItem(){}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>2,clearInterval(){},Date};
  vm.runInNewContext(fs.readFileSync('nodered_data/ui/control.js','utf8'),context);
  return {context,get,sent,controls,receive:p=>receive({payload:p})};
}
test('UI waits for server authentication and device ACK; clicking never invents actuator success',()=>{
  const u=ui();
  u.get('ad-login-email').value='linh';u.get('ad-login-password').value='secret';
  u.context.window.adHandleLogin({preventDefault(){}});
  assert.equal(u.sent[0].payload.password,'secret'); assert.notEqual(u.get('view-dashboard').style.display,'block');
  u.receive({kind:'auth',ok:true});
  u.receive({kind:'connection',online:true,last_seen_ms:Date.now()});
  assert.equal(u.controls[0].disabled,false);
  u.context.window.adControlRack('RETRACT');
  assert.equal(u.sent.at(-1).payload.action,'SET_ROD');assert.equal(u.controls[0].disabled,true);
  assert.equal(u.get('ad-rack-badge').textContent,'Chưa có trạng thái');
  u.receive({kind:'command_result',status:'TIMEOUT',reason:'ACK_TIMEOUT'});
  assert.equal(u.get('ad-rack-badge').textContent,'Chưa có trạng thái');
  u.receive({kind:'command_result',status:'ACCEPTED',reason:'OK',resulting_state:{rod_state:'RETRACTED',fan_state:'OFF',light_state:'OFF',control_mode:'MANUAL',light_mode:'AUTO',total_drying_sec:10}});
  assert.equal(u.get('ad-rack-badge').textContent,'Dưới hiên');
  u.receive({kind:'connection',online:false}); assert.equal(u.controls[0].disabled,true);
});
test('reset cancellation sends nothing and simulation forwards hardware commands when device is online',()=>{
  const u=ui(); u.receive({kind:'auth',ok:true});u.receive({kind:'connection',online:true});
  u.context.window.adControlRack('RESET_TIMER'); assert.equal(u.sent.length,0);
  u.receive({kind:'simulation',enabled:true});u.context.window.adToggleFan();
  assert.equal(u.sent.at(-1).topic,'device_command');
  assert.equal(u.sent.at(-1).payload.action,'SET_FAN');
  u.receive({kind:'command_result',status:'ACCEPTED',reason:'OK'});
  u.context.window.adSimulateWeather('SHOWER');
  assert.equal(u.sent.at(-1).topic,'aerodry/g21/sim/esp32_01/telemetry');
  assert.ok(u.sent.some(m=>m.topic==='device_command'&&m.payload.action==='SET_ROD'));
});
test('multi-device and logout reset actuator states so esp32_01 fan does not bleed into esp32_02',()=>{
  const u=ui();
  // 1. Đăng nhập vào esp32_01 và bật quạt
  u.receive({kind:'auth',ok:true,deviceId:'esp32_01'});
  u.receive({kind:'simulation',enabled:true});
  u.context.window.adToggleFan();
  assert.equal(u.get('ad-fan-label').textContent, 'Đang bật');

  // 2. Đăng xuất -> Quạt và mọi trạng thái phải lập tức được reset
  u.context.window.adLogout();
  assert.equal(u.get('ad-fan-label').textContent, 'Đang tắt');

  // 3. Đăng nhập vào esp32_02 -> Phải là giao diện sạch, quạt TẮT, không bị rò rỉ trạng thái từ esp32_01
  u.receive({kind:'auth',ok:true,deviceId:'esp32_02'});
  assert.equal(u.get('ad-fan-label').textContent, 'Đang tắt');
  assert.equal(u.get('ad-device-badge').textContent, 'Thiết bị: esp32_02');

  // 4. Nếu esp32_01 gửi telemetry khi đang ở esp32_02, phải bị bỏ qua
  u.receive({device_id:'esp32_01',temperature:32,fan:true,fan_active:true});
  assert.equal(u.get('ad-fan-label').textContent, 'Đang tắt');

  // 5. Đăng xuất khỏi esp32_02 và đăng nhập lại esp32_01 -> Khôi phục chính xác trạng thái quạt BẬT từ Device Shadow
  u.context.window.adLogout();
  u.receive({kind:'auth',ok:true,deviceId:'esp32_01',device_state:{fan_active:true,rack_state:0,drying_seconds:120}});
  assert.equal(u.get('ad-fan-label').textContent, 'Đang bật');
  assert.equal(u.get('ad-rack-badge').textContent, 'Dưới hiên');
  assert.equal(u.get('ad-timer-clock').textContent, '00:02:00');
});

test('humidity dialog: suppressed when fan is already active, shown only when fan is off', () => {
  const u = ui();
  u.receive({ kind: 'auth', ok: true, deviceId: 'esp32_01' });
  u.receive({ kind: 'simulation', enabled: true });

  // 1. Quạt đang TẮT -> Kích hoạt thời tiết độ ẩm cao -> Hộp thoại hỏi bật quạt HIỂN THỊ
  assert.equal(u.get('ad-fan-label').textContent, 'Đang tắt');
  u.context.window.adSimulateWeather('HUMIDITY');
  assert.equal(u.get('ad-humidity-dialog').style.display, 'flex');

  // 2. Người dùng bật quạt -> Hộp thoại tự động ẨN
  u.context.window.adToggleFan();
  assert.equal(u.get('ad-fan-label').textContent, 'Đang bật');
  assert.equal(u.get('ad-humidity-dialog').style.display, 'none');

  // 3. Khi quạt đang BẬT -> Kích hoạt lại độ ẩm cao kéo dài -> KHÔNG ĐƯỢC HIỂN THỊ hộp thoại hỏi bật quạt
  u.context.window.adSimulateWeather('HUMIDITY');
  assert.equal(u.get('ad-humidity-dialog').style.display, 'none');
});
