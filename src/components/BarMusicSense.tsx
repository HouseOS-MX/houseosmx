"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import styles from "./BarMusicSense.module.css";

type MusicMatch={artist:string;title:string;album:string|null;timecode:string|null;song_link:string|null};
type RecognitionState="idle"|"listening"|"recognizing"|"matched"|"no_match"|"setup"|"error";
type WakeLockLike={released:boolean;release:()=>Promise<void>;addEventListener:(type:"release",listener:()=>void)=>void};
type WakeLockNavigator=Navigator&{wakeLock?:{request:(type:"screen")=>Promise<WakeLockLike>}};

type RecognitionPayload={
 ok?:boolean;
 error?:string;
 detail?:string;
 detected_at?:string;
 match?:MusicMatch|null;
 level_dbfs?:number|null;
};

const PROPERTY_ID="apapacho";
const ZONE="bar";
const DEVICE_NAME="Apapacho Bar browser sensor";
const SAMPLE_MS=8_000;
const BETWEEN_SAMPLES_MS=12_000;
const HEARTBEAT_MS=20_000;
const SETUP_RETRY_MS=60_000;

const sleep=(ms:number)=>new Promise<void>(resolve=>window.setTimeout(resolve,ms));

function clientId(){
 const key="houseos_sense_client_id";
 const existing=window.localStorage.getItem(key);
 if(existing)return existing;
 const created=typeof crypto.randomUUID==="function"?crypto.randomUUID():`sense-${Date.now()}-${Math.random().toString(36).slice(2)}`;
 window.localStorage.setItem(key,created);
 return created;
}

function preferredMimeType(){
 if(typeof MediaRecorder==="undefined")return "";
 return ["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(type=>MediaRecorder.isTypeSupported(type))||"";
}

function extensionForMime(mime:string){return mime.includes("mp4")?"m4a":"webm"}

function formatClock(value:Date|null){return value?value.toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit",second:"2-digit"}):"—"}

export default function BarMusicSense(){
 const [active,setActive]=useState(false);
 const [starting,setStarting]=useState(false);
 const [recognition,setRecognition]=useState<RecognitionState>("idle");
 const [nowPlaying,setNowPlaying]=useState<MusicMatch|null>(null);
 const [levelDbfs,setLevelDbfs]=useState<number|null>(null);
 const [wakeLockActive,setWakeLockActive]=useState(false);
 const [wakeLockSupported,setWakeLockSupported]=useState<boolean|null>(null);
 const [lastSync,setLastSync]=useState<Date|null>(null);
 const [lastRecognition,setLastRecognition]=useState<Date|null>(null);
 const [online,setOnline]=useState(true);
 const [error,setError]=useState("");

 const runningRef=useRef(false);
 const streamRef=useRef<MediaStream|null>(null);
 const audioContextRef=useRef<AudioContext|null>(null);
 const analyserRef=useRef<AnalyserNode|null>(null);
 const wakeLockRef=useRef<WakeLockLike|null>(null);
 const heartbeatTimerRef=useRef<number|null>(null);
 const providerConfiguredRef=useRef(true);
 const clientIdRef=useRef("");

 const acquireWakeLock=useCallback(async()=>{
  const nav=navigator as WakeLockNavigator;
  if(!nav.wakeLock?.request){setWakeLockSupported(false);setWakeLockActive(false);return}
  setWakeLockSupported(true);
  if(document.visibilityState!=="visible"||wakeLockRef.current&&!wakeLockRef.current.released)return;
  try{
   const sentinel=await nav.wakeLock.request("screen");
   wakeLockRef.current=sentinel;
   setWakeLockActive(true);
   sentinel.addEventListener("release",()=>{if(wakeLockRef.current===sentinel)wakeLockRef.current=null;setWakeLockActive(false)});
  }catch{setWakeLockActive(false)}
 },[]);

 const heartbeat=useCallback(async(action="heartbeat")=>{
  if(!clientIdRef.current)return;
  try{
   const response=await fetch("/api/senses/music",{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",body:JSON.stringify({
    action,
    client_id:clientIdRef.current,
    property_id:PROPERTY_ID,
    zone:ZONE,
    device_name:DEVICE_NAME,
    microphone_active:Boolean(streamRef.current?.active),
    wake_lock_active:Boolean(wakeLockRef.current&&!wakeLockRef.current.released),
    online:navigator.onLine,
    user_agent:navigator.userAgent,
    last_error:error||null,
   })});
   if(response.ok)setLastSync(new Date());
  }catch{/* Sensor health is best-effort; recognition surfaces connection failures. */}
 },[error]);

 const currentLevel=useCallback(()=>{
  const analyser=analyserRef.current;
  if(!analyser)return null;
  const data=new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);
  let squares=0;
  for(const sample of data)squares+=sample*sample;
  const rms=Math.sqrt(squares/data.length);
  if(!Number.isFinite(rms)||rms<=0)return -100;
  return Math.max(-100,20*Math.log10(rms));
 },[]);

 const captureBlob=useCallback(async()=>{
  const stream=streamRef.current;
  if(!stream||!stream.active)throw new Error("Microphone stream is not active.");
  const mime=preferredMimeType();
  const recorder=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);
  const chunks:BlobPart[]=[];
  const levels:number[]=[];
  return await new Promise<{blob:Blob;level:number|null;mime:string}>((resolve,reject)=>{
   let finished=false;
   const finish=(fn:()=>void)=>{if(finished)return;finished=true;window.clearInterval(levelTimer);window.clearTimeout(stopTimer);fn()};
   recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data)};
   recorder.onerror=()=>finish(()=>reject(new Error("Browser audio recording failed.")));
   recorder.onstop=()=>finish(()=>{
    const actualMime=recorder.mimeType||mime||"audio/webm";
    const blob=new Blob(chunks,{type:actualMime});
    const validLevels=levels.filter(value=>Number.isFinite(value));
    const average=validLevels.length?validLevels.reduce((sum,value)=>sum+value,0)/validLevels.length:null;
    resolve({blob,level:average,mime:actualMime});
   });
   const levelTimer=window.setInterval(()=>{const value=currentLevel();if(value!==null){levels.push(value);setLevelDbfs(value)}},250);
   const stopTimer=window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop()},SAMPLE_MS);
   recorder.start(500);
  });
 },[currentLevel]);

 const recognizeOnce=useCallback(async()=>{
  if(!runningRef.current)return;
  setRecognition("recognizing");
  try{
   const captured=await captureBlob();
   if(!runningRef.current)return;
   if(captured.blob.size===0)throw new Error("The microphone returned an empty sample.");
   const form=new FormData();
   form.append("audio",captured.blob,`houseos-bar-${Date.now()}.${extensionForMime(captured.mime)}`);
   form.append("client_id",clientIdRef.current);
   form.append("property_id",PROPERTY_ID);
   form.append("zone",ZONE);
   form.append("device_name",DEVICE_NAME);
   form.append("detected_at",new Date().toISOString());
   form.append("sample_seconds",String(SAMPLE_MS/1000));
   if(captured.level!==null)form.append("level_dbfs",String(captured.level));

   const response=await fetch("/api/senses/music",{method:"POST",body:form,cache:"no-store"});
   const payload=await response.json() as RecognitionPayload;
   if(!response.ok){
    if(payload.error==="recognition_not_configured"){
     providerConfiguredRef.current=false;
     setRecognition("setup");
     setError("Music recognition is ready in House OS but needs the AudD API token in Supabase.");
     return;
    }
    throw new Error(payload.detail||payload.error||"Music recognition unavailable.");
   }
   providerConfiguredRef.current=true;
   setError("");
   setLastSync(new Date());
   setLastRecognition(new Date(payload.detected_at||Date.now()));
   if(typeof payload.level_dbfs==="number")setLevelDbfs(payload.level_dbfs);
   if(payload.match){setNowPlaying(payload.match);setRecognition("matched")}else setRecognition("no_match");
  }catch(caught){
   setRecognition("error");
   setError(caught instanceof Error?caught.message:"Music recognition unavailable.");
  }
 },[captureBlob]);

 const recognitionLoop=useCallback(async()=>{
  while(runningRef.current){
   await recognizeOnce();
   if(!runningRef.current)break;
   await sleep(providerConfiguredRef.current?BETWEEN_SAMPLES_MS:SETUP_RETRY_MS);
  }
 },[recognizeOnce]);

 const releaseResources=useCallback(async()=>{
  runningRef.current=false;
  if(heartbeatTimerRef.current!==null){window.clearInterval(heartbeatTimerRef.current);heartbeatTimerRef.current=null}
  streamRef.current?.getTracks().forEach(track=>track.stop());
  streamRef.current=null;
  analyserRef.current=null;
  if(audioContextRef.current){void audioContextRef.current.close();audioContextRef.current=null}
  const sentinel=wakeLockRef.current;
  wakeLockRef.current=null;
  if(sentinel&&!sentinel.released){try{await sentinel.release()}catch{/* already released */}}
  setWakeLockActive(false);
 },[]);

 const stop=useCallback(async()=>{
  const wasRunning=runningRef.current;
  await releaseResources();
  if(wasRunning)await heartbeat("stop");
  setActive(false);
  setRecognition("idle");
 },[heartbeat,releaseResources]);

 const start=useCallback(async()=>{
  if(active||starting)return;
  setStarting(true);setError("");setNowPlaying(null);
  try{
   if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined")throw new Error("This browser does not support microphone sensing.");
   clientIdRef.current=clientId();
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
   streamRef.current=stream;
   const AudioContextCtor=window.AudioContext;
   const audioContext=new AudioContextCtor();
   await audioContext.resume();
   const analyser=audioContext.createAnalyser();
   analyser.fftSize=2048;
   audioContext.createMediaStreamSource(stream).connect(analyser);
   audioContextRef.current=audioContext;
   analyserRef.current=analyser;
   runningRef.current=true;
   providerConfiguredRef.current=true;
   setActive(true);
   setRecognition("listening");
   setOnline(navigator.onLine);
   await acquireWakeLock();
   await heartbeat();
   heartbeatTimerRef.current=window.setInterval(()=>{void heartbeat()},HEARTBEAT_MS);
   void recognitionLoop();
  }catch(caught){
   await releaseResources();
   setActive(false);
   setRecognition("error");
   setError(caught instanceof Error?caught.message:"Could not start Music Sense.");
  }finally{setStarting(false)}
 },[acquireWakeLock,active,heartbeat,recognitionLoop,releaseResources,starting]);

 useEffect(()=>{
  setOnline(navigator.onLine);
  const visibility=()=>{if(runningRef.current&&document.visibilityState==="visible")void acquireWakeLock()};
  const onlineHandler=()=>{setOnline(true);if(runningRef.current)void heartbeat()};
  const offlineHandler=()=>setOnline(false);
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("online",onlineHandler);
  window.addEventListener("offline",offlineHandler);
  return()=>{document.removeEventListener("visibilitychange",visibility);window.removeEventListener("online",onlineHandler);window.removeEventListener("offline",offlineHandler);void releaseResources()};
 },[acquireWakeLock,heartbeat,releaseResources]);

 const recognitionLabel=recognition==="setup"?"SETUP REQUIRED":recognition==="error"?"ERROR":recognition==="recognizing"?"IDENTIFYING":recognition==="matched"?"MATCHED":recognition==="no_match"?"LISTENING":active?"LISTENING":"OFF";
 const senseStatus=active?recognition==="setup"?"SENSE LIVE · RECOGNITION SETUP":"SENSE LIVE":"SENSE OFF";

 return <section className={`card ${styles.card}`}>
  <div className="cardhead"><h3>Music Sense</h3><span className={active?styles.live:styles.off}>{senseStatus}</span></div>
  <div className={styles.nowPlaying}>
   <span>NOW PLAYING</span>
   <b>{nowPlaying?nowPlaying.title:active?"Listening for music":"Start the bar sensor"}</b>
   <p>{nowPlaying?`${nowPlaying.artist}${nowPlaying.album?` · ${nowPlaying.album}`:""}`:"House OS listens in short samples and stores recognition metadata, not raw audio."}</p>
  </div>
  <div className={styles.healthGrid}>
   <div><span>Microphone</span><b>{active&&streamRef.current?.active?"ACTIVE":"OFF"}</b><small>browser audio sensor</small></div>
   <div><span>Recognition</span><b>{recognitionLabel}</b><small>{lastRecognition?`last result ${formatClock(lastRecognition)}`:"AudD recognition"}</small></div>
   <div><span>Wake lock</span><b>{wakeLockActive?"ACTIVE":wakeLockSupported===false?"UNSUPPORTED":active?"RETRYING":"OFF"}</b><small>{wakeLockActive?"screen protected from inactivity":"keep this page visible"}</small></div>
   <div><span>Mic level</span><b>{levelDbfs===null?"—":`${levelDbfs.toFixed(1)} dBFS`}</b><small>relative signal · not calibrated SPL</small></div>
  </div>
  <div className={styles.statusRow}><span>Last House OS sync</span><b>{formatClock(lastSync)}</b><span>{online?"NETWORK ONLINE":"NETWORK OFFLINE"}</span></div>
  {error&&<p className={styles.error}>{error}</p>}
  <p className="policy"><strong>Browser pilot:</strong> keep this Bar Dashboard open on the plugged-in iPad or phone. Wake Lock prevents normal inactivity sleep when supported; manually locking the device or switching apps can pause browser sensing.</p>
  <div className="actions">{active?<button className="btn" onClick={()=>void stop()}>Stop Sense</button>:<button className="btn primary" disabled={starting} onClick={()=>void start()}>{starting?"Starting…":"Start Music Sense"}</button>}</div>
 </section>;
}
