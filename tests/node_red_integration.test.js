'use strict';
const {test} = require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {once}=require('node:events');
const {localBroker}=require('./helpers/local-broker');
const tab2 = require('../backend/tab2_control');
const { ControlGateway, routeMessage } = tab2;

function waitFor(check,label,timeout=10000) {
  return new Promise((resolve,reject)=>{
    const end=Date.now()+timeout;
    const timer=setInterval(()=>{if(check()){clearInterval(timer);resolve();}else if(Date.now()>end){clearInterval(timer);reject(Error('Timeout: '+label));}},20);
  });
}
test('deployed Node-RED flow sends MQTT and matches ACK, then rejects Offline without publishing', {timeout:30000}, async(t)=>{
  const RED=require('node-red');
  const userDir=fs.mkdtempSync(path.join(os.tmpdir(),'aerodry-nodered-'));
  t.after(()=>fs.rmSync(userDir,{recursive:true,force:true}));
  const server=http.createServer();
  const broker=await localBroker();
  t.after(()=>Promise.all([
    broker.close(),
    new Promise((resolve,reject)=>{
      if (!server.listening) return resolve();
      server.close(err=>err ? reject(err) : resolve());
    })
  ]));

  const subscriptions=new Set();
  broker.events.on('subscribe',topics=>{
    for (const {topic} of topics) subscriptions.add(topic);
  });
  const heartbeatTopic='aerodry/g21/esp32_01/heartbeat';
  const ackTopic='aerodry/g21/esp32_01/ack';
  const nodes=JSON.parse(fs.readFileSync('nodered_data/flows.json','utf8'));
  const cfg=nodes.find(n=>n.type==='mqtt-broker'); cfg.broker='127.0.0.1';cfg.port=String(broker.port);
  fs.writeFileSync(path.join(userDir,'flows.json'),JSON.stringify(nodes));
  const gateway=new ControlGateway({verifyIdentity:(e,p)=>e==='test'&&p==='test'});
  RED.init(server,{userDir,flowFile:'flows.json',httpAdminRoot:false,httpNodeRoot:'/',
    nodesDir:path.dirname(require.resolve('node-red-dashboard/package.json')),credentialSecret:false,
    functionGlobalContext:{aeroDryControl:gateway,aeroDryRoute:routeMessage,aeroDryTab2:tab2},
    logging:{console:{level:'error',metrics:false,audit:false}}});
  server.on('request',RED.httpNode);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const feedback=[]; const commands=[];
  broker.events.on('publish',packet=>{if(packet.topic.endsWith('/cmd'))commands.push(packet);});
  try {
    await RED.start();
    await waitFor(()=>RED.nodes.getNode('fn_linh_control_gateway'),'function load');
    RED.nodes.getNode('ui_stitch_webapp').on('input',msg=>feedback.push(msg));
    await waitFor(()=>gateway.brokerOnline,'MQTT connect');
    await waitFor(()=>subscriptions.has(heartbeatTopic)&&subscriptions.has(ackTopic),'MQTT subscriptions');
    const heartbeat={device_id:'esp32_01',group_id:'G21_24C11',boot_id:'boot1',connection_id:1,status:'ONLINE'};
    broker.publish(heartbeatTopic,JSON.stringify(heartbeat));
    await waitFor(()=>gateway.connection(Date.now()).online,'live heartbeat');
    const router=RED.nodes.getNode('fn_linh_control_gateway');
    router.receive({topic:'login_action',socketid:'browser-A',payload:{email:'test',password:'test'}});
    await waitFor(()=>feedback.some(m=>m.payload.kind==='auth'&&m.payload.ok),'auth feedback');
    router.receive({topic:'device_command',socketid:'browser-A',payload:{action:'SET_ROD',params:{target:'RETRACTED'}}});
    await waitFor(()=>commands.length===1,'MQTT command');
    const cmd=JSON.parse(commands[0].payload);
    assert.equal(commands[0].retain,false); assert.equal(commands[0].qos,0);
    broker.publish(ackTopic,JSON.stringify({device_id:'esp32_01',boot_id:'boot1',connection_id:1,
      cmd_id:cmd.cmd_id,status:'ACCEPTED',reason:'OK',resulting_state:{rod_state:'RETRACTED'}}));
    await waitFor(()=>feedback.some(m=>m.payload.status==='ACCEPTED'),'ACK return to UI');
    const accepted=feedback.find(m=>m.payload.status==='ACCEPTED'); assert.equal(accepted.socketid,'browser-A');
    broker.publish(heartbeatTopic,JSON.stringify({...heartbeat,status:'OFFLINE'}));
    await waitFor(()=>!gateway.connection(Date.now()).online,'LWT offline');
    router.receive({topic:'device_command',socketid:'browser-A',payload:{action:'RESET_COUNTER',confirmed:true}});
    await waitFor(()=>feedback.some(m=>m.payload.reason==='DEVICE_OFFLINE'),'offline rejection');
    assert.equal(commands.length,1);
  } finally {
    await RED.stop();
  }
});
