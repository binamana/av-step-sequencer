import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import "./App.css";

const CHANNEL_COUNT = 8;
const STEP_COUNT = 16;
const STORAGE_KEY = "av-step-sequencer-clean-project";
const DB_NAME = "av-step-sequencer-clean-db";
const DB_VERSION = 1;
const STORE_NAME = "media";

type SourceMethod = "none" | "recorded" | "imported";
type RecordingMode = "audio" | "video" | "av" | null;
type VideoOutputMode = "mono" | "split";
type MiniPreviewSize = 100 | 150 | 200;

type VideoFx = {
  r: number;
  g: number;
  b: number;
  invert: number;
  glitch: number;
  pixelate: number;
};

type AudioFx = {
  distortion: number;
  reverb: number;
  flanger: number;
  delay: number;
};

type Channel = {
  id: number;
  name: string;
  steps: boolean[];

  volume: number;
  pitch: number;
  pitchFine: number;

  audioFx: AudioFx;
  videoFx: VideoFx;

  audioMethod: SourceMethod;
  audioName: string;
  audioUrl: string | null;
  audioStart: number;
  audioEnd: number;
  audioDuration: number;

  videoMethod: SourceMethod;
  videoName: string;
  videoUrl: string | null;
  videoStart: number;
  videoEnd: number;
  videoDuration: number;
};

type ProjectFile = {
  app: "AV_STEP_SEQUENCER";
  version: 1;
  data: {
    bpm: number;
    swing: number;
    metronomeOn: boolean;
    masterVolume: number;
    masterFilter: number;
    videoOutputMode: VideoOutputMode;
    selectedChannelId: number;
    channels: Channel[];
  };
  media: Array<{
    channelId: number;
    type: "audio" | "video";
    dataUrl: string;
  }>;
};

function defaultAudioFx(): AudioFx {
  return {
    distortion: 0,
    reverb: 0,
    flanger: 0,
    delay: 0,
  };
}

function defaultVideoFx(): VideoFx {
  return {
    r: 100,
    g: 100,
    b: 100,
    invert: 0,
    glitch: 0,
    pixelate: 0,
  };
}

function createChannels(): Channel[] {
  return Array.from({ length: CHANNEL_COUNT }, (_, index) => ({
    id: index,
    name: `CH ${index + 1}`,
    steps: Array.from({ length: STEP_COUNT }, () => false),

    volume: 80,
    pitch: 0,
    pitchFine: 0,

    audioFx: defaultAudioFx(),
    videoFx: defaultVideoFx(),

    audioMethod: "none",
    audioName: "",
    audioUrl: null,
    audioStart: 0,
    audioEnd: 0,
    audioDuration: 0,

    videoMethod: "none",
    videoName: "",
    videoUrl: null,
    videoStart: 0,
    videoEnd: 0,
    videoDuration: 0,
  }));
}

function randomSteps() {
  return Array.from({ length: STEP_COUNT }, () => Math.random() < 0.35);
}

function randomAudioFx(): AudioFx {
  return {
    distortion: Math.floor(Math.random() * 101),
    reverb: Math.floor(Math.random() * 101),
    flanger: Math.floor(Math.random() * 101),
    delay: Math.floor(Math.random() * 101),
  };
}

function randomVideoFx(): VideoFx {
  return {
    r: Math.floor(40 + Math.random() * 161),
    g: Math.floor(40 + Math.random() * 161),
    b: Math.floor(40 + Math.random() * 161),
    invert: Math.floor(Math.random() * 101),
    glitch: Math.floor(Math.random() * 101),
    pixelate: Math.floor(Math.random() * 101),
  };
}

function formatTime(value: number) {
  return `${value.toFixed(3)}s`;
}

function mediaKey(channelId: number, type: "audio" | "video") {
  return `channel-${channelId}-${type}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function putBlob(channelId: number, type: "audio" | "video", blob: Blob) {
  const db = await openDb();

  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(blob, mediaKey(channelId, type));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getBlob(channelId: number, type: "audio" | "video") {
  const db = await openDb();

  return new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).get(mediaKey(channelId, type));

    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function deleteChannelBlobs(channelId: number) {
  const db = await openDb();

  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);

    store.delete(mediaKey(channelId, "audio"));
    store.delete(mediaKey(channelId, "video"));

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearAllStoredMedia() {
  const db = await openDb();

  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).clear();

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string) {
  const [header, base64] = dataUrl.split(",");
  const mimeMatch = header.match(/data:(.*?);base64/);
  const mimeType = mimeMatch ? mimeMatch[1] : "application/octet-stream";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new Blob([bytes], { type: mimeType });
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = fileName;
  a.click();

  URL.revokeObjectURL(url);
}

function getVideoDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement("video");

    video.preload = "metadata";
    video.src = url;

    video.onloadedmetadata = () => {
      resolve(Number.isFinite(video.duration) ? video.duration : 0);
    };

    video.onerror = () => resolve(0);
  });
}

function makeDistortionCurve(amount: number) {
  const samples = 44100;
  const curve = new Float32Array(samples);
  const drive = 1 + amount * 38;

  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;

    curve[i] = Math.tanh(x * drive);
  }

  return curve;
}

function makeReverbImpulse(audioContext: AudioContext, amount: number) {
  const seconds = 0.25 + amount * 2;
  const decay = 1.5 + amount * 3;
  const length = Math.floor(audioContext.sampleRate * seconds);
  const buffer = audioContext.createBuffer(2, length, audioContext.sampleRate);

  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const data = buffer.getChannelData(ch);

    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }

  return buffer;
}

function applyAudioFx(
  audioContext: AudioContext,
  inputNode: AudioNode,
  channel: Channel,
  destination: AudioNode,
  stopTime: number
) {
  let current: AudioNode = inputNode;
  const fx = channel.audioFx;

  if (fx.distortion > 0) {
    const amount = fx.distortion / 100;

    const dry = audioContext.createGain();
    const wet = audioContext.createGain();
    const preGain = audioContext.createGain();
    const shaper = audioContext.createWaveShaper();
    const outputTrim = audioContext.createGain();
    const mix = audioContext.createGain();

    shaper.curve = makeDistortionCurve(amount);
    shaper.oversample = "4x";

    preGain.gain.value = 1 + amount * 4;
    outputTrim.gain.value = 1 / (1 + amount * 1.8);

    dry.gain.value = 1 - amount * 0.65;
    wet.gain.value = amount * 0.95;

    current.connect(dry);
    current.connect(preGain);

    preGain.connect(shaper);
    shaper.connect(outputTrim);
    outputTrim.connect(wet);

    dry.connect(mix);
    wet.connect(mix);

    current = mix;
  }

  if (fx.flanger > 0) {
    const amount = fx.flanger / 100;

    const dry = audioContext.createGain();
    const wet = audioContext.createGain();
    const delay = audioContext.createDelay(0.04);
    const feedback = audioContext.createGain();
    const mix = audioContext.createGain();

    const lfo = audioContext.createOscillator();
    const lfoDepth = audioContext.createGain();

    dry.gain.value = 1;
    wet.gain.value = amount * 0.85;

    delay.delayTime.value = 0.0025 + amount * 0.004;
    feedback.gain.value = Math.min(0.82, 0.12 + amount * 0.68);

    lfo.type = "sine";
    lfo.frequency.value = 0.08 + amount * 1.9;
    lfoDepth.gain.value = 0.001 + amount * 0.0065;

    lfo.connect(lfoDepth);
    lfoDepth.connect(delay.delayTime);

    current.connect(dry);
    current.connect(delay);

    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);

    dry.connect(mix);
    wet.connect(mix);

    current = mix;

    lfo.start(audioContext.currentTime);
    lfo.stop(stopTime + 1);
  }

  if (fx.delay > 0) {
    const amount = fx.delay / 100;

    const dry = audioContext.createGain();
    const wet = audioContext.createGain();
    const delay = audioContext.createDelay(1);
    const feedback = audioContext.createGain();
    const mix = audioContext.createGain();

    dry.gain.value = 1;
    wet.gain.value = amount * 0.6;
    delay.delayTime.value = 0.07 + amount * 0.45;
    feedback.gain.value = Math.min(0.7, amount * 0.65);

    current.connect(dry);
    current.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);

    dry.connect(mix);
    wet.connect(mix);

    current = mix;
  }

  if (fx.reverb > 0) {
    const amount = fx.reverb / 100;

    const dry = audioContext.createGain();
    const wet = audioContext.createGain();
    const convolver = audioContext.createConvolver();
    const mix = audioContext.createGain();

    convolver.buffer = makeReverbImpulse(audioContext, amount);
    dry.gain.value = 1;
    wet.gain.value = amount * 0.7;

    current.connect(dry);
    current.connect(convolver);
    convolver.connect(wet);

    dry.connect(mix);
    wet.connect(mix);

    current = mix;
  }

  current.connect(destination);
}
function drawVhsNoise(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  amount: number
) {
  if (amount <= 0) return;

  const strength = amount / 100;
  const time = Date.now();

  context.save();

  context.globalAlpha = 0.08 + strength * 0.22;
  context.fillStyle = "#ffffff";

  const lineGap = Math.max(3, Math.floor(10 - strength * 6));

  for (let lineY = y; lineY < y + height; lineY += lineGap) {
    context.fillRect(x, lineY, width, 1);
  }

  const noiseCount = Math.floor(60 + strength * 520);

  for (let i = 0; i < noiseCount; i += 1) {
    const noiseX = x + Math.random() * width;
    const noiseY = y + Math.random() * height;
    const noiseW = 1 + Math.random() * (1 + strength * 4);
    const noiseH = 1 + Math.random() * (1 + strength * 2);

    context.globalAlpha = 0.05 + Math.random() * strength * 0.45;
    context.fillStyle = Math.random() > 0.5 ? "#ffffff" : "#b7d7ff";
    context.fillRect(noiseX, noiseY, noiseW, noiseH);
  }

  const bandCount = Math.floor(1 + strength * 5);

  for (let i = 0; i < bandCount; i += 1) {
    const bandY =
      y + ((time * (0.03 + i * 0.01) + i * 83) % Math.max(1, height));
    const bandHeight = 2 + Math.random() * (5 + strength * 18);

    context.globalAlpha = 0.05 + strength * 0.18;
    context.fillStyle = i % 2 === 0 ? "#ffffff" : "#79a8ff";
    context.fillRect(x, bandY, width, bandHeight);
  }

  const colorLineCount = Math.floor(strength * 14);

  for (let i = 0; i < colorLineCount; i += 1) {
    const lineY = y + Math.random() * height;
    const lineWidth = width * (0.2 + Math.random() * 0.8);
    const lineX = x + Math.random() * Math.max(1, width - lineWidth);

    context.globalAlpha = 0.06 + strength * 0.16;
    context.fillStyle =
      i % 3 === 0 ? "#ff4f7a" : i % 3 === 1 ? "#4fffa1" : "#4f8cff";
    context.fillRect(lineX, lineY, lineWidth, 1 + Math.random() * 2);
  }

  if (strength > 0.35) {
    const trackingHeight = height * (0.03 + strength * 0.08);

    context.globalAlpha = 0.12 + strength * 0.15;
    context.fillStyle = "#ffffff";
    context.fillRect(
      x,
      y + height - trackingHeight - Math.sin(time * 0.004) * 8,
      width,
      trackingHeight
    );
  }

  context.restore();
}

function drawVideoFx(
  context: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  channel: Channel,
  x: number,
  y: number,
  width: number,
  height: number
) {
  const fx = channel.videoFx;

  context.save();

  context.filter = fx.invert > 0 ? `invert(${fx.invert}%)` : "none";

  const pixelAmount = fx.pixelate / 10;

  if (pixelAmount > 0) {
    const pixelSize = Math.max(1, 1 + pixelAmount);
    const smallWidth = Math.max(40, Math.floor(width / pixelSize));
    const smallHeight = Math.max(40, Math.floor(height / pixelSize));

    const offscreen = document.createElement("canvas");
    const offscreenContext = offscreen.getContext("2d");

    offscreen.width = smallWidth;
    offscreen.height = smallHeight;

    if (offscreenContext) {
      offscreenContext.drawImage(video, 0, 0, smallWidth, smallHeight);

      context.imageSmoothingEnabled = false;
      context.drawImage(offscreen, x, y, width, height);
      context.imageSmoothingEnabled = true;
    }
  } else {
    context.drawImage(video, x, y, width, height);
  }

  context.filter = "none";

  context.globalAlpha = 0.22;
  context.globalCompositeOperation = "screen";
  context.fillStyle = `rgb(${Math.min(255, fx.r * 1.6)}, ${Math.min(
    255,
    fx.g * 1.6
  )}, ${Math.min(255, fx.b * 1.6)})`;
  context.fillRect(x, y, width, height);

  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-over";

  drawVhsNoise(context, x, y, width, height, fx.glitch);

  context.restore();
}

function WaveformCanvas({
  buffer,
  start,
  end,
  duration,
}: {
  buffer: AudioBuffer | null;
  start: number;
  end: number;
  duration: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const context = canvas.getContext("2d");
    if (!context) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const width = rect.width;
    const height = rect.height;

    context.fillStyle = "#0c0d11";
    context.fillRect(0, 0, width, height);

    context.strokeStyle = "#30323a";
    context.beginPath();
    context.moveTo(0, height / 2);
    context.lineTo(width, height / 2);
    context.stroke();

    if (!buffer) {
      context.fillStyle = "#777";
      context.font = "13px Arial";
      context.textAlign = "center";
      context.fillText("No audio loaded", width / 2, height / 2 + 5);
      return;
    }

    const data = buffer.getChannelData(0);
    const samplesPerPixel = Math.max(1, Math.floor(data.length / width));

    context.strokeStyle = "#73b4ff";
    context.beginPath();

    for (let x = 0; x < width; x += 1) {
      const startSample = x * samplesPerPixel;
      const endSample = Math.min(startSample + samplesPerPixel, data.length);

      let min = 1;
      let max = -1;

      for (let i = startSample; i < endSample; i += 1) {
        const sample = data[i];

        if (sample < min) min = sample;
        if (sample > max) max = sample;
      }

      context.moveTo(x, ((1 - min) / 2) * height);
      context.lineTo(x, ((1 - max) / 2) * height);
    }

    context.stroke();

    if (duration > 0) {
      const startX = (start / duration) * width;
      const endX = (end / duration) * width;

      context.fillStyle = "rgba(47, 128, 237, 0.18)";
      context.fillRect(startX, 0, Math.max(0, endX - startX), height);

      context.strokeStyle = "#ffd27a";
      context.lineWidth = 2;

      context.beginPath();
      context.moveTo(startX, 0);
      context.lineTo(startX, height);
      context.stroke();

      context.beginPath();
      context.moveTo(endX, 0);
      context.lineTo(endX, height);
      context.stroke();
    }
  }, [buffer, start, end, duration]);

  return <canvas className="waveform-canvas" ref={canvasRef} />;
}

function VideoCanvasPlayer({
  channel,
  triggerCount,
  label,
}: {
  channel: Channel;
  triggerCount: number;
  label?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationRef = useRef<number | null>(null);

  function stopLoop() {
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
  }

  function drawLoop() {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas) return;

    const context = canvas.getContext("2d");
    if (!context) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;

    if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    context.fillStyle = "#000000";
    context.fillRect(0, 0, rect.width, rect.height);

    if (video.readyState >= 2) {
      drawVideoFx(context, video, channel, 0, 0, rect.width, rect.height);
    }

    animationRef.current = requestAnimationFrame(drawLoop);
  }

  useEffect(() => {
    return () => stopLoop();
  }, []);

  useEffect(() => {
    const video = videoRef.current;

    if (!video || !channel.videoUrl || triggerCount <= 0) return;

    const safeStart = Math.max(
      0,
      Math.min(channel.videoStart, channel.videoDuration)
    );

    video.currentTime = safeStart;
    video.play().catch(() => {});

    stopLoop();
    drawLoop();
  }, [
    triggerCount,
    channel.videoUrl,
    channel.videoStart,
    channel.videoEnd,
    channel.videoDuration,
    channel.videoFx.r,
    channel.videoFx.g,
    channel.videoFx.b,
    channel.videoFx.invert,
    channel.videoFx.glitch,
    channel.videoFx.pixelate,
  ]);

  function onTimeUpdate() {
    const video = videoRef.current;

    if (!video) return;

    if (channel.videoEnd > 0 && video.currentTime >= channel.videoEnd) {
      video.pause();
      video.currentTime = channel.videoEnd;
      stopLoop();
    }
  }

  return (
    <div className="video-canvas-player">
      {label && <div className="video-label">{label}</div>}

      {channel.videoUrl ? (
        <>
          <video
            ref={videoRef}
            className="hidden-video"
            muted
            playsInline
            src={channel.videoUrl}
            onTimeUpdate={onTimeUpdate}
          />
          <canvas ref={canvasRef} className="video-canvas" />
        </>
      ) : (
        <div className="empty-video">No Video</div>
      )}
    </div>
  );
}

function RecordingPreviewMonitor({
  stream,
  recordingMode,
  recordingChannelId,
}: {
  stream: MediaStream | null;
  recordingMode: RecordingMode;
  recordingChannelId: number | null;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!videoRef.current) return;

    videoRef.current.srcObject = stream;

    if (stream) {
      videoRef.current.play().catch(() => {});
    }
  }, [stream]);

  if (!stream || recordingMode === "audio" || recordingChannelId === null) {
    return null;
  }

  return (
    <aside className="recording-preview-monitor">
      <div className="recording-preview-header">
        <span className="record-dot" />
        <strong>
          REC CH {recordingChannelId + 1}{" "}
          {recordingMode === "av" ? "AUDIO + VIDEO" : "VIDEO"}
        </strong>
      </div>

      <video
        ref={videoRef}
        className="recording-preview-video"
        muted
        autoPlay
        playsInline
      />
    </aside>
  );
}

function App() {
  const [channels, setChannels] = useState<Channel[]>(createChannels);
  const channelsRef = useRef<Channel[]>(channels);

  const [selectedChannelId, setSelectedChannelId] = useState(0);

  const [bpm, setBpm] = useState(120);
  const [swing, setSwing] = useState(0);
  const [metronomeOn, setMetronomeOn] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);

  const [masterVolume, setMasterVolume] = useState(85);
  const [masterFilter, setMasterFilter] = useState(50);

  const [videoOutputMode, setVideoOutputMode] =
    useState<VideoOutputMode>("mono");

  const [activeVideoChannelId, setActiveVideoChannelId] = useState<number | null>(
    null
  );
  const [monoTrigger, setMonoTrigger] = useState(0);
  const [splitTriggers, setSplitTriggers] = useState<Record<number, number>>({});
  const [selectedVideoPreviewTrigger, setSelectedVideoPreviewTrigger] =
    useState(0);

  const [isMiniPreviewOpen, setIsMiniPreviewOpen] = useState(true);
  const [miniPreviewSize, setMiniPreviewSize] = useState<MiniPreviewSize>(100);

  const [recordingMode, setRecordingMode] = useState<RecordingMode>(null);
  const [recordingChannelId, setRecordingChannelId] = useState<number | null>(
    null
  );
  const [recordingPreviewStream, setRecordingPreviewStream] =
    useState<MediaStream | null>(null);

  const [projectLoaded, setProjectLoaded] = useState(false);
  const [audioBufferVersion, setAudioBufferVersion] = useState(0);
  const [isExporting, setIsExporting] = useState(false);

  const audioContextRef = useRef<AudioContext | null>(null);
  const masterInputRef = useRef<GainNode | null>(null);
  const masterFilterRef = useRef<BiquadFilterNode | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const audioBuffersRef = useRef<Map<number, AudioBuffer>>(new Map());

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);
  const recorderStreamRef = useRef<MediaStream | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);

  const selectedChannel = channels.find((item) => item.id === selectedChannelId);
  const previewChannel =
    channels.find((item) => item.id === activeVideoChannelId) || selectedChannel;

  const selectedAudioBuffer =
    selectedChannel !== undefined
      ? audioBuffersRef.current.get(selectedChannel.id) || null
      : null;

  const filterRotation = -135 + (masterFilter / 100) * 270;

  useEffect(() => {
    channelsRef.current = channels;
  }, [channels]);

  function getAudioContext() {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }

    return audioContextRef.current;
  }

  function ensureMasterGraph() {
    const audioContext = getAudioContext();

    if (!masterInputRef.current || !masterFilterRef.current || !masterGainRef.current) {
      const input = audioContext.createGain();
      const filter = audioContext.createBiquadFilter();
      const gain = audioContext.createGain();

      input.connect(filter);
      filter.connect(gain);
      gain.connect(audioContext.destination);

      masterInputRef.current = input;
      masterFilterRef.current = filter;
      masterGainRef.current = gain;
    }

    updateMasterGraph();

    return {
      input: masterInputRef.current,
      filter: masterFilterRef.current,
      gain: masterGainRef.current,
    };
  }

  function updateMasterGraph() {
    const audioContext = audioContextRef.current;
    const filter = masterFilterRef.current;
    const gain = masterGainRef.current;

    if (!audioContext || !filter || !gain) return;

    gain.gain.setTargetAtTime(masterVolume / 100, audioContext.currentTime, 0.01);

    if (masterFilter === 50) {
      filter.type = "allpass";
      filter.frequency.setTargetAtTime(20000, audioContext.currentTime, 0.01);
      filter.Q.setTargetAtTime(0.001, audioContext.currentTime, 0.01);
      return;
    }

    if (masterFilter < 50) {
      const normalized = masterFilter / 50;
      const minCutoff = 120;
      const maxCutoff = 20000;
      const cutoff = minCutoff * Math.pow(maxCutoff / minCutoff, normalized);

      filter.type = "lowpass";
      filter.frequency.setTargetAtTime(cutoff, audioContext.currentTime, 0.01);
      filter.Q.setTargetAtTime(0.8, audioContext.currentTime, 0.01);
      return;
    }

    const normalized = (masterFilter - 50) / 50;
    const minCutoff = 20;
    const maxCutoff = 8000;
    const cutoff = minCutoff * Math.pow(maxCutoff / minCutoff, normalized);

    filter.type = "highpass";
    filter.frequency.setTargetAtTime(cutoff, audioContext.currentTime, 0.01);
    filter.Q.setTargetAtTime(0.8, audioContext.currentTime, 0.01);
  }

  useEffect(() => {
    updateMasterGraph();
  }, [masterVolume, masterFilter]);

  async function decodeAudio(channelId: number, blob: Blob) {
    const audioContext = getAudioContext();
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await audioContext.decodeAudioData(arrayBuffer);

    audioBuffersRef.current.set(channelId, decoded);
    setAudioBufferVersion((value) => value + 1);

    return decoded;
  }

  function playClick(stepIndex: number, destination?: AudioNode) {
    if (!metronomeOn) return;

    const audioContext = getAudioContext();
    const graph = ensureMasterGraph();

    const target = destination || graph.input;

    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();

    osc.type = "square";
    osc.frequency.value = stepIndex % 4 === 0 ? 1200 : 800;

    gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      stepIndex % 4 === 0 ? 0.24 : 0.13,
      audioContext.currentTime + 0.005
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.045);

    osc.connect(gain);
    gain.connect(target);

    osc.start(audioContext.currentTime);
    osc.stop(audioContext.currentTime + 0.05);
  }

  function playChannel(channel: Channel, destination?: AudioNode) {
    const buffer = audioBuffersRef.current.get(channel.id);
    if (!buffer) return;

    const audioContext = getAudioContext();
    const graph = ensureMasterGraph();

    const target = destination || graph.input;

    const source = audioContext.createBufferSource();
    const gain = audioContext.createGain();

    const start = Math.max(0, Math.min(channel.audioStart, buffer.duration));
    const end = Math.max(start + 0.001, Math.min(channel.audioEnd, buffer.duration));
    const duration = end - start;

    const totalPitch = channel.pitch + channel.pitchFine;
    const playbackRate = Math.pow(2, totalPitch / 12);

    const audibleDuration = duration / playbackRate;
    const stopTime = audioContext.currentTime + audibleDuration + 2;

    source.buffer = buffer;
    source.playbackRate.value = playbackRate;
    gain.gain.value = channel.volume / 100;

    source.connect(gain);
    applyAudioFx(audioContext, gain, channel, target, stopTime);

    source.start(audioContext.currentTime, start, duration);
  }

  function triggerStep(stepIndex: number) {
    playClick(stepIndex);

    const activeChannels = channelsRef.current.filter(
      (channel) => channel.steps[stepIndex]
    );

    activeChannels.forEach((channel) => playChannel(channel));

    const videoChannels = activeChannels.filter((channel) => channel.videoUrl);

    if (videoChannels.length === 0) return;

    if (videoOutputMode === "mono") {
      const loudest = videoChannels.reduce((best, item) =>
        item.volume > best.volume ? item : best
      );

      setActiveVideoChannelId(loudest.id);
      setMonoTrigger((value) => value + 1);
      return;
    }

    setSplitTriggers((previous) => {
      const next = { ...previous };

      videoChannels.forEach((channel) => {
        next[channel.id] = (next[channel.id] || 0) + 1;
      });

      return next;
    });
  }

  useEffect(() => {
    if (!isPlaying) return;

    triggerStep(currentStep);

    const secondsPerBeat = 60 / bpm;
    const baseStepMs = (secondsPerBeat / 4) * 1000;
    const swingOffset = baseStepMs * 0.45 * (swing / 100);
    const delay =
      currentStep % 2 === 0 ? baseStepMs + swingOffset : baseStepMs - swingOffset;

    const timer = window.setTimeout(() => {
      setCurrentStep((step) => (step + 1) % STEP_COUNT);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [isPlaying, currentStep, bpm, swing, metronomeOn]);

  async function startPlayback() {
    const audioContext = getAudioContext();
    ensureMasterGraph();

    if (audioContext.state === "suspended") {
      await audioContext.resume();
    }

    setCurrentStep(0);
    setActiveVideoChannelId(null);
    setIsPlaying(true);
  }

  function stopPlayback() {
    setIsPlaying(false);
    setCurrentStep(0);
    setActiveVideoChannelId(null);
  }

  function toggleStep(channelId: number, stepIndex: number) {
    setChannels((previous) =>
      previous.map((channel) => {
        if (channel.id !== channelId) return channel;

        const nextSteps = [...channel.steps];
        nextSteps[stepIndex] = !nextSteps[stepIndex];

        return {
          ...channel,
          steps: nextSteps,
        };
      })
    );
  }

  function updateChannel(channelId: number, updater: (channel: Channel) => Channel) {
    setChannels((previous) =>
      previous.map((channel) => (channel.id === channelId ? updater(channel) : channel))
    );
  }

  async function importAudio(channelId: number, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);

    try {
      const decoded = await decodeAudio(channelId, file);
      await putBlob(channelId, "audio", file);

      updateChannel(channelId, (channel) => ({
        ...channel,
        audioMethod: "imported",
        audioName: file.name,
        audioUrl: url,
        audioStart: 0,
        audioEnd: decoded.duration,
        audioDuration: decoded.duration,
      }));
    } catch {
      alert("오디오 파일을 읽을 수 없습니다. WAV 또는 MP3로 다시 시도해보세요.");
    }

    event.target.value = "";
  }

  async function importVideo(channelId: number, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);
    const duration = await getVideoDuration(url);

    await putBlob(channelId, "video", file);

    updateChannel(channelId, (channel) => ({
      ...channel,
      videoMethod: "imported",
      videoName: file.name,
      videoUrl: url,
      videoStart: 0,
      videoEnd: duration,
      videoDuration: duration,
    }));

    event.target.value = "";
  }

  function cleanupRecorderStream() {
    if (recorderStreamRef.current) {
      recorderStreamRef.current.getTracks().forEach((track) => track.stop());
    }

    recorderStreamRef.current = null;
    setRecordingPreviewStream(null);
  }

  async function startRecording(channelId: number, mode: Exclude<RecordingMode, null>) {
    if (recordingMode || recorderRef.current) {
      alert("이미 녹음/녹화 중입니다. 먼저 Stop Recording을 눌러주세요.");
      return;
    }

    cleanupRecorderStream();

    try {
      const constraints: MediaStreamConstraints =
        mode === "audio"
          ? { audio: true, video: false }
          : mode === "video"
          ? { audio: false, video: true }
          : { audio: true, video: true };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);

      if (mode === "video" || mode === "av") {
        setRecordingPreviewStream(stream);
      } else {
        setRecordingPreviewStream(null);
      }

      const recorder = new MediaRecorder(stream);
      recorderChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recorderChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const chunks = [...recorderChunksRef.current];
        recorderChunksRef.current = [];

        const blob = new Blob(chunks, {
          type: mode === "audio" ? "audio/webm" : "video/webm",
        });
        const url = URL.createObjectURL(blob);

        recorderRef.current = null;
        setRecordingMode(null);
        setRecordingChannelId(null);
        setRecordingPreviewStream(null);

        if (mode === "audio") {
          try {
            const decoded = await decodeAudio(channelId, blob);
            await putBlob(channelId, "audio", blob);

            updateChannel(channelId, (channel) => ({
              ...channel,
              audioMethod: "recorded",
              audioName: `Recorded Audio CH ${channelId + 1}`,
              audioUrl: url,
              audioStart: 0,
              audioEnd: decoded.duration,
              audioDuration: decoded.duration,
            }));
          } catch {
            alert("녹음된 오디오를 읽을 수 없습니다.");
          }
        }

        if (mode === "video") {
          const duration = await getVideoDuration(url);
          await putBlob(channelId, "video", blob);

          updateChannel(channelId, (channel) => ({
            ...channel,
            videoMethod: "recorded",
            videoName: `Recorded Video CH ${channelId + 1}`,
            videoUrl: url,
            videoStart: 0,
            videoEnd: duration,
            videoDuration: duration,
          }));
        }

        if (mode === "av") {
          let decoded: AudioBuffer | null = null;

          try {
            decoded = await decodeAudio(channelId, blob);
            await putBlob(channelId, "audio", blob);
          } catch {
            decoded = null;
          }

          const duration = await getVideoDuration(url);
          await putBlob(channelId, "video", blob);

          updateChannel(channelId, (channel) => ({
            ...channel,
            audioMethod: decoded ? "recorded" : channel.audioMethod,
            audioName: decoded ? `Recorded A/V Audio CH ${channelId + 1}` : channel.audioName,
            audioUrl: decoded ? url : channel.audioUrl,
            audioStart: decoded ? 0 : channel.audioStart,
            audioEnd: decoded ? decoded.duration : channel.audioEnd,
            audioDuration: decoded ? decoded.duration : channel.audioDuration,

            videoMethod: "recorded",
            videoName: `Recorded A/V Video CH ${channelId + 1}`,
            videoUrl: url,
            videoStart: 0,
            videoEnd: duration,
            videoDuration: duration,
          }));
        }
      };

      recorderRef.current = recorder;
      recorderStreamRef.current = stream;
      setRecordingMode(mode);
      setRecordingChannelId(channelId);

      recorder.start();
    } catch (error) {
      console.error(error);

      const mediaError = error as Error;

      cleanupRecorderStream();
      recorderRef.current = null;
      setRecordingMode(null);
      setRecordingChannelId(null);
      setRecordingPreviewStream(null);

      alert(
        `마이크/카메라 접근에 실패했습니다.\n\n에러 이름: ${mediaError.name}\n에러 내용: ${mediaError.message}`
      );
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }

    cleanupRecorderStream();
  }

  async function clearMedia(channelId: number) {
    await deleteChannelBlobs(channelId);
    audioBuffersRef.current.delete(channelId);
    setAudioBufferVersion((value) => value + 1);

    updateChannel(channelId, (channel) => ({
      ...channel,
      audioMethod: "none",
      audioName: "",
      audioUrl: null,
      audioStart: 0,
      audioEnd: 0,
      audioDuration: 0,
      videoMethod: "none",
      videoName: "",
      videoUrl: null,
      videoStart: 0,
      videoEnd: 0,
      videoDuration: 0,
    }));
  }

  function buildProjectData() {
    return {
      bpm,
      swing,
      metronomeOn,
      masterVolume,
      masterFilter,
      videoOutputMode,
      selectedChannelId,
      channels: channels.map((channel) => ({
        ...channel,
        audioUrl: null,
        videoUrl: null,
      })),
    };
  }

  function saveToLocalStorage() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildProjectData()));
  }
    useEffect(() => {
    if (projectLoaded) {
      saveToLocalStorage();
    }
  }, [
    projectLoaded,
    channels,
    bpm,
    swing,
    metronomeOn,
    masterVolume,
    masterFilter,
    videoOutputMode,
    selectedChannelId,
  ]);

  async function saveProjectFile() {
    saveToLocalStorage();

    const media: ProjectFile["media"] = [];

    for (const channel of channels) {
      const audioBlob = await getBlob(channel.id, "audio");
      const videoBlob = await getBlob(channel.id, "video");

      if (audioBlob) {
        media.push({
          channelId: channel.id,
          type: "audio",
          dataUrl: await blobToDataUrl(audioBlob),
        });
      }

      if (videoBlob) {
        media.push({
          channelId: channel.id,
          type: "video",
          dataUrl: await blobToDataUrl(videoBlob),
        });
      }
    }

    const projectFile: ProjectFile = {
      app: "AV_STEP_SEQUENCER",
      version: 1,
      data: buildProjectData(),
      media,
    };

    downloadBlob(
      new Blob([JSON.stringify(projectFile)], { type: "application/json" }),
      "av-step-sequencer-project.avseq.json"
    );
  }

  async function handleNewProject() {
    const confirmed = window.confirm(
      "현재 프로젝트의 모든 스텝, 오디오, 비디오, FX 설정이 초기화됩니다.\n\n새 프로젝트를 시작할까요?"
    );

    if (!confirmed) return;

    stopPlayback();

    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }

    cleanupRecorderStream();

    try {
      await clearAllStoredMedia();
    } catch (error) {
      console.error(error);
      alert("저장된 미디어를 초기화하는 중 문제가 발생했습니다.");
      return;
    }

    localStorage.removeItem(STORAGE_KEY);
    audioBuffersRef.current.clear();

    setChannels(createChannels());
    setSelectedChannelId(0);

    setBpm(120);
    setSwing(0);
    setMetronomeOn(true);
    setCurrentStep(0);
    setIsPlaying(false);

    setMasterVolume(85);
    setMasterFilter(50);

    setVideoOutputMode("mono");
    setActiveVideoChannelId(null);
    setMonoTrigger(0);
    setSplitTriggers({});
    setSelectedVideoPreviewTrigger(0);

    setIsMiniPreviewOpen(true);
    setMiniPreviewSize(100);

    setRecordingMode(null);
    setRecordingChannelId(null);
    setRecordingPreviewStream(null);

    setAudioBufferVersion((value) => value + 1);

    alert("새 프로젝트가 생성되었습니다.");
  }

  async function loadProjectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const parsed = JSON.parse(await file.text()) as ProjectFile;

      if (parsed.app !== "AV_STEP_SEQUENCER") {
        alert("프로젝트 파일이 아닙니다.");
        return;
      }

      const restoredChannels: Channel[] = parsed.data.channels.map((channel: Channel) => {
        const legacyAudioFx = channel.audioFx as Partial<AudioFx> & {
          phaser?: number;
        };

        return {
          ...channel,
          audioUrl: null,
          videoUrl: null,
          pitch: typeof channel.pitch === "number" ? channel.pitch : 0,
          pitchFine: typeof channel.pitchFine === "number" ? channel.pitchFine : 0,
          audioFx: {
            distortion:
              typeof legacyAudioFx.distortion === "number"
                ? legacyAudioFx.distortion
                : 0,
            reverb:
              typeof legacyAudioFx.reverb === "number" ? legacyAudioFx.reverb : 0,
            flanger:
              typeof legacyAudioFx.flanger === "number"
                ? legacyAudioFx.flanger
                : typeof legacyAudioFx.phaser === "number"
                ? legacyAudioFx.phaser
                : 0,
            delay:
              typeof legacyAudioFx.delay === "number" ? legacyAudioFx.delay : 0,
          },
          videoFx: channel.videoFx || defaultVideoFx(),
        };
      });

      audioBuffersRef.current.clear();

      for (const item of parsed.media) {
        const blob = dataUrlToBlob(item.dataUrl);
        await putBlob(item.channelId, item.type, blob);

        const url = URL.createObjectURL(blob);
        const target = restoredChannels.find((channel) => channel.id === item.channelId);

        if (!target) continue;

        if (item.type === "audio") {
          target.audioUrl = url;
          const decoded = await decodeAudio(item.channelId, blob);

          if (!target.audioDuration) {
            target.audioDuration = decoded.duration;
            target.audioEnd = decoded.duration;
          }
        }

        if (item.type === "video") {
          target.videoUrl = url;

          if (!target.videoDuration) {
            const duration = await getVideoDuration(url);
            target.videoDuration = duration;
            target.videoEnd = duration;
          }
        }
      }

      setBpm(parsed.data.bpm);
      setSwing(parsed.data.swing);
      setMetronomeOn(parsed.data.metronomeOn);
      setMasterVolume(parsed.data.masterVolume);
      setMasterFilter(parsed.data.masterFilter);
      setVideoOutputMode(parsed.data.videoOutputMode);
      setSelectedChannelId(parsed.data.selectedChannelId);
      setChannels(restoredChannels);

      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.data));

      alert("프로젝트를 불러왔습니다.");
    } catch (error) {
      console.error(error);
      alert("프로젝트 파일을 불러오지 못했습니다.");
    }

    event.target.value = "";
  }

  async function restoreProject() {
    const saved = localStorage.getItem(STORAGE_KEY);

    if (!saved) {
      setProjectLoaded(true);
      return;
    }

    try {
      const data = JSON.parse(saved);

      if (typeof data.bpm === "number") setBpm(data.bpm);
      if (typeof data.swing === "number") setSwing(data.swing);
      if (typeof data.metronomeOn === "boolean") setMetronomeOn(data.metronomeOn);
      if (typeof data.masterVolume === "number") setMasterVolume(data.masterVolume);
      if (typeof data.masterFilter === "number") setMasterFilter(data.masterFilter);

      if (data.videoOutputMode === "mono" || data.videoOutputMode === "split") {
        setVideoOutputMode(data.videoOutputMode);
      }

      if (typeof data.selectedChannelId === "number") {
        setSelectedChannelId(data.selectedChannelId);
      }

      if (Array.isArray(data.channels)) {
        const restored = await Promise.all(
          data.channels.map(async (channel: Channel) => {
            const legacyAudioFx = channel.audioFx as Partial<AudioFx> & {
              phaser?: number;
            };

            const next: Channel = {
              ...channel,
              audioUrl: null,
              videoUrl: null,
              pitch: typeof channel.pitch === "number" ? channel.pitch : 0,
              pitchFine:
                typeof channel.pitchFine === "number" ? channel.pitchFine : 0,
              audioFx: {
                distortion:
                  typeof legacyAudioFx.distortion === "number"
                    ? legacyAudioFx.distortion
                    : 0,
                reverb:
                  typeof legacyAudioFx.reverb === "number"
                    ? legacyAudioFx.reverb
                    : 0,
                flanger:
                  typeof legacyAudioFx.flanger === "number"
                    ? legacyAudioFx.flanger
                    : typeof legacyAudioFx.phaser === "number"
                    ? legacyAudioFx.phaser
                    : 0,
                delay:
                  typeof legacyAudioFx.delay === "number" ? legacyAudioFx.delay : 0,
              },
              videoFx: channel.videoFx || defaultVideoFx(),
            };

            const audioBlob = await getBlob(channel.id, "audio");

            if (audioBlob) {
              next.audioUrl = URL.createObjectURL(audioBlob);

              try {
                const decoded = await decodeAudio(channel.id, audioBlob);

                if (!next.audioDuration) {
                  next.audioDuration = decoded.duration;
                  next.audioEnd = decoded.duration;
                }
              } catch {
                console.log("Audio restore failed");
              }
            }

            const videoBlob = await getBlob(channel.id, "video");

            if (videoBlob) {
              next.videoUrl = URL.createObjectURL(videoBlob);

              if (!next.videoDuration) {
                const duration = await getVideoDuration(next.videoUrl);
                next.videoDuration = duration;
                next.videoEnd = duration;
              }
            }

            return next;
          })
        );

        setChannels(restored);
      }
    } catch {
      console.log("restore failed");
    }

    setProjectLoaded(true);
  }

  useEffect(() => {
    restoreProject();

    return () => cleanupRecorderStream();
  }, []);

  async function exportFinalAV() {
    if (isExporting) return;

    setIsExporting(true);

    try {
      const audioContext = getAudioContext();

      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 720;

      const maybeContext = canvas.getContext("2d");

      if (!maybeContext) {
        alert("Canvas를 만들 수 없습니다.");
        setIsExporting(false);
        return;
      }

      const context: CanvasRenderingContext2D = maybeContext;

      const canvasStream = canvas.captureStream(30);
      const audioDestination = audioContext.createMediaStreamDestination();

      const input = audioContext.createGain();
      const filter = audioContext.createBiquadFilter();
      const gain = audioContext.createGain();

      input.connect(filter);
      filter.connect(gain);
      gain.connect(audioDestination);

      gain.gain.value = masterVolume / 100;

      if (masterFilter === 50) {
        filter.type = "allpass";
      } else if (masterFilter < 50) {
        const normalized = masterFilter / 50;
        filter.type = "lowpass";
        filter.frequency.value = 120 * Math.pow(20000 / 120, normalized);
        filter.Q.value = 0.8;
      } else {
        const normalized = (masterFilter - 50) / 50;
        filter.type = "highpass";
        filter.frequency.value = 20 * Math.pow(8000 / 20, normalized);
        filter.Q.value = 0.8;
      }

      const stream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...audioDestination.stream.getAudioTracks(),
      ]);

      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      const videoMap = new Map<number, HTMLVideoElement>();

      for (const channel of channels) {
        if (!channel.videoUrl) continue;

        const video = document.createElement("video");
        video.src = channel.videoUrl;
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";

        videoMap.set(channel.id, video);
      }

      let monoChannelId: number | null = null;
      let drawing = true;

      function drawFrame() {
        context.fillStyle = "#000000";
        context.fillRect(0, 0, canvas.width, canvas.height);

        if (videoOutputMode === "mono") {
          const channel =
            channels.find((item) => item.id === monoChannelId) || null;

          if (channel) {
            const video = videoMap.get(channel.id);

            if (video) {
              drawVideoFx(context, video, channel, 0, 0, canvas.width, canvas.height);
            }
          } else {
            context.fillStyle = "#111111";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.fillStyle = "#777777";
            context.font = "36px Arial";
            context.textAlign = "center";
            context.fillText("Mono Video Output", canvas.width / 2, canvas.height / 2);
          }
        } else {
          const cellWidth = canvas.width / 4;
          const cellHeight = canvas.height / 2;

          channels.forEach((channel, index) => {
            const x = (index % 4) * cellWidth;
            const y = Math.floor(index / 4) * cellHeight;

            context.fillStyle = "#050505";
            context.fillRect(x, y, cellWidth, cellHeight);

            const video = videoMap.get(channel.id);

            if (video) {
              drawVideoFx(context, video, channel, x, y, cellWidth, cellHeight);
            }

            context.strokeStyle = "#222222";
            context.strokeRect(x, y, cellWidth, cellHeight);

            context.fillStyle = "rgba(0, 0, 0, 0.65)";
            context.fillRect(x + 10, y + 10, 58, 24);

            context.fillStyle = "#ffffff";
            context.font = "16px Arial";
            context.textAlign = "left";
            context.fillText(channel.name, x + 18, y + 28);
          });
        }

        if (drawing) {
          requestAnimationFrame(drawFrame);
        }
      }

      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: "video/webm" }));
        };
      });

      recorder.start();
      drawFrame();

      const secondsPerBeat = 60 / bpm;
      const baseStepMs = (secondsPerBeat / 4) * 1000;

      let elapsed = 0;

      for (let stepIndex = 0; stepIndex < STEP_COUNT; stepIndex += 1) {
        window.setTimeout(() => {
          playClick(stepIndex, input);

          const activeChannels = channels.filter((channel) => channel.steps[stepIndex]);

          activeChannels.forEach((channel) => playChannel(channel, input));

          const videoChannels = activeChannels.filter((channel) => channel.videoUrl);

          if (videoChannels.length > 0) {
            if (videoOutputMode === "mono") {
              const loudest = videoChannels.reduce((best, item) =>
                item.volume > best.volume ? item : best
              );

              monoChannelId = loudest.id;

              const video = videoMap.get(loudest.id);

              if (video) {
                video.currentTime = loudest.videoStart;
                video.play().catch(() => {});
              }
            } else {
              videoChannels.forEach((channel) => {
                const video = videoMap.get(channel.id);

                if (video) {
                  video.currentTime = channel.videoStart;
                  video.play().catch(() => {});
                }
              });
            }
          }
        }, elapsed);

        const swingOffset = baseStepMs * 0.45 * (swing / 100);
        elapsed +=
          stepIndex % 2 === 0 ? baseStepMs + swingOffset : baseStepMs - swingOffset;
      }

      window.setTimeout(() => {
        drawing = false;
        videoMap.forEach((video) => video.pause());
        recorder.stop();
      }, elapsed + 800);

      const blob = await done;

      downloadBlob(blob, "av-step-sequencer-export.webm");
      alert("Export 완료: WebM 파일이 다운로드되었습니다.");
    } catch (error) {
      console.error(error);
      alert("Export 중 문제가 발생했습니다.");
    }

    setIsExporting(false);
  }

  if (!selectedChannel || !previewChannel) return null;

  const selectedAudioLength = Math.max(
    0,
    selectedChannel.audioEnd - selectedChannel.audioStart
  );

  const selectedVideoLength = Math.max(
    0,
    selectedChannel.videoEnd - selectedChannel.videoStart
  );

  const isRecordingSelected =
    recordingChannelId === selectedChannel.id && recordingMode !== null;

  return (
    <main className="app">
      <header className="top-bar">
        <div>
          <h1>AV Step Sequencer</h1>
          <p>8 Channel / 16 Step / Audio + Video Sequencer</p>
        </div>

        <div className="project-actions">
          <button onClick={handleNewProject}>New Project</button>
          <button onClick={saveProjectFile}>Save Project File</button>
          <button onClick={() => fileInputRef.current?.click()}>Load Project File</button>
          <input
            ref={fileInputRef}
            className="hidden-input"
            type="file"
            accept=".json,.avseq.json,application/json"
            onChange={loadProjectFile}
          />
          <button onClick={exportFinalAV} disabled={isExporting}>
            {isExporting ? "Exporting..." : "Export Final AV"}
          </button>
        </div>
      </header>

      <section className="control-panel">
        <div className="transport">
          <button onClick={startPlayback}>Play</button>
          <button onClick={stopPlayback}>Stop</button>

          <label>
            BPM
            <input
              type="number"
              min="40"
              max="240"
              value={bpm}
              onChange={(event) => setBpm(Number(event.target.value))}
            />
          </label>

          <label>
            Swing
            <input
              type="range"
              min="0"
              max="100"
              value={swing}
              onChange={(event) => setSwing(Number(event.target.value))}
            />
            <strong>{swing}%</strong>
          </label>

          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={metronomeOn}
              onChange={(event) => setMetronomeOn(event.target.checked)}
            />
            Metronome
          </label>
        </div>

        <div className="master-panel">
          <div>
            <label>
              Master Volume
              <strong>{masterVolume}%</strong>
            </label>
            <input
              type="range"
              min="0"
              max="100"
              value={masterVolume}
              onChange={(event) => setMasterVolume(Number(event.target.value))}
            />
          </div>

          <div className="filter-panel">
            <div className="filter-title">
              <span>DJ Cutoff Filter</span>
              <strong>
                {masterFilter === 50
                  ? "Neutral"
                  : masterFilter < 50
                  ? "Low-pass"
                  : "High-pass"}
              </strong>
            </div>

            <div className="knob-wrapper">
              <div
                className="knob"
                style={{ transform: `rotate(${filterRotation}deg)` }}
              >
                <div className="knob-marker" />
              </div>

              <input
                className="knob-input"
                type="range"
                min="0"
                max="100"
                value={masterFilter}
                onChange={(event) => setMasterFilter(Number(event.target.value))}
              />
            </div>

            <div className="knob-labels">
              <span>LPF</span>
              <span>0</span>
              <span>HPF</span>
            </div>
          </div>
        </div>
      </section>

      <section className="video-mode-panel">
        <span>Video Output Mode</span>
        <button
          className={videoOutputMode === "mono" ? "active" : ""}
          onClick={() => setVideoOutputMode("mono")}
        >
          Mono Trigger View
        </button>
        <button
          className={videoOutputMode === "split" ? "active" : ""}
          onClick={() => setVideoOutputMode("split")}
        >
          8 Split View
        </button>
      </section>

      <section className="video-output" ref={outputRef}>
        <button
          className="fullscreen-button"
          onClick={() => outputRef.current?.requestFullscreen()}
        >
          Fullscreen Preview
        </button>

        {videoOutputMode === "mono" ? (
          <VideoCanvasPlayer channel={previewChannel} triggerCount={monoTrigger} />
        ) : (
          <div className="split-grid">
            {channels.map((channel) => (
              <VideoCanvasPlayer
                key={channel.id}
                channel={channel}
                triggerCount={splitTriggers[channel.id] || 0}
                label={channel.name}
              />
            ))}
          </div>
        )}
      </section>

      <section className="random-panel">
        <span>Step Random</span>
        <button
          onClick={() =>
            updateChannel(selectedChannel.id, (channel) => ({
              ...channel,
              steps: randomSteps(),
            }))
          }
        >
          Random Selected CH
        </button>
        <button
          onClick={() =>
            setChannels((previous) =>
              previous.map((channel) => ({
                ...channel,
                steps: randomSteps(),
              }))
            )
          }
        >
          Random All CH
        </button>
        <button
          onClick={() =>
            updateChannel(selectedChannel.id, (channel) => ({
              ...channel,
              steps: Array.from({ length: STEP_COUNT }, () => false),
            }))
          }
        >
          Clear Selected CH
        </button>
        <button
          onClick={() =>
            setChannels((previous) =>
              previous.map((channel) => ({
                ...channel,
                steps: Array.from({ length: STEP_COUNT }, () => false),
              }))
            )
          }
        >
          Clear All
        </button>
      </section>

      <section className="sequencer">
        <div className="sequencer-row header-row">
          <div className="channel-name">CH</div>
          {Array.from({ length: STEP_COUNT }, (_, index) => (
            <div
              key={index}
              className={[
                "step-number",
                currentStep === index ? "current" : "",
                index % 4 === 0 ? "beat" : "",
              ].join(" ")}
            >
              {index + 1}
            </div>
          ))}
        </div>

        {channels.map((channel) => (
          <div
            key={channel.id}
            className={[
              "sequencer-row",
              selectedChannelId === channel.id ? "selected-row" : "",
            ].join(" ")}
          >
            <button
              className="channel-name"
              onClick={() => setSelectedChannelId(channel.id)}
            >
              {channel.name}
            </button>

            {channel.steps.map((isOn, index) => (
              <button
                key={index}
                className={[
                  "step",
                  isOn ? "on" : "",
                  currentStep === index ? "current" : "",
                  index % 4 === 0 ? "beat" : "",
                ].join(" ")}
                onClick={() => toggleStep(channel.id, index)}
              />
            ))}
          </div>
        ))}
      </section>

      <section className="workspace">
        <aside className="channel-list">
          <h2>Channels</h2>

          {channels.map((channel) => (
            <button
              key={channel.id}
              className={[
                "channel-button",
                selectedChannelId === channel.id ? "active" : "",
              ].join(" ")}
              onClick={() => setSelectedChannelId(channel.id)}
            >
              <span>{channel.name}</span>
              <span>{channel.volume}%</span>
            </button>
          ))}
        </aside>

        <section className="editor">
          <div className="editor-header">
            <div>
              <span className="badge">CH {selectedChannel.id + 1}</span>
              <h2>{selectedChannel.name} Settings</h2>
            </div>

            <button onClick={() => clearMedia(selectedChannel.id)}>Clear Media</button>
          </div>

          <div className="channel-volume">
            <label>
              Channel Volume
              <strong>{selectedChannel.volume}%</strong>
            </label>
            <input
              type="range"
              min="0"
              max="100"
              value={selectedChannel.volume}
              onChange={(event) =>
                updateChannel(selectedChannel.id, (channel) => ({
                  ...channel,
                  volume: Number(event.target.value),
                }))
              }
            />
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Audio FX</h3>
                <p>Distortion / Reverb / Flanger / Delay</p>
              </div>

              <div className="button-group">
                <button
                  onClick={() =>
                    updateChannel(selectedChannel.id, (channel) => ({
                      ...channel,
                      audioFx: defaultAudioFx(),
                    }))
                  }
                >
                  Reset Audio FX
                </button>
                <button
                  onClick={() =>
                    updateChannel(selectedChannel.id, (channel) => ({
                      ...channel,
                      audioFx: randomAudioFx(),
                    }))
                  }
                >
                  Random This Channel
                </button>
                <button
                  onClick={() =>
                    setChannels((previous) =>
                      previous.map((channel) => ({
                        ...channel,
                        audioFx: randomAudioFx(),
                      }))
                    )
                  }
                >
                  Random All
                </button>
              </div>
            </div>

            <div className="fx-grid">
              {(["distortion", "reverb", "flanger", "delay"] as Array<
                keyof AudioFx
              >).map((key) => (
                <label key={key}>
                  <span>{key}</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={selectedChannel.audioFx[key]}
                    onChange={(event) =>
                      updateChannel(selectedChannel.id, (channel) => ({
                        ...channel,
                        audioFx: {
                          ...channel.audioFx,
                          [key]: Number(event.target.value),
                        },
                      }))
                    }
                  />
                  <strong>{selectedChannel.audioFx[key]}%</strong>
                </label>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Audio Sample Editor</h3>
                <p>Fine Pitch / Coarse Pitch / Trim / Waveform</p>
              </div>

              <div className="button-group">
                <button
                  onClick={() => playChannel(selectedChannel)}
                  disabled={!selectedAudioBuffer}
                >
                  Preview Audio Trim
                </button>
                <button
                  onClick={() =>
                    updateChannel(selectedChannel.id, (channel) => ({
                      ...channel,
                      audioStart: 0,
                      audioEnd: channel.audioDuration,
                    }))
                  }
                  disabled={!selectedAudioBuffer}
                >
                  Reset Trim
                </button>
              </div>
            </div>

            <div className="pitch-control">
              <div className="pitch-split-grid">
                <div className="pitch-half">
                  <label>
                    Fine Pitch
                    <strong>
                      {selectedChannel.pitchFine > 0 ? "+" : ""}
                      {selectedChannel.pitchFine.toFixed(2)} st
                    </strong>
                  </label>

                  <input
                    type="range"
                    min="-2"
                    max="2"
                    step="0.01"
                    value={selectedChannel.pitchFine}
                    onChange={(event) =>
                      updateChannel(selectedChannel.id, (channel) => ({
                        ...channel,
                        pitchFine: Number(event.target.value),
                      }))
                    }
                  />

                  <div className="pitch-labels">
                    <span>-2</span>
                    <span>0</span>
                    <span>+2</span>
                  </div>
                </div>

                <div className="pitch-half">
                  <label>
                    Coarse Pitch
                    <strong>
                      {selectedChannel.pitch > 0 ? "+" : ""}
                      {selectedChannel.pitch} st
                    </strong>
                  </label>

                  <input
                    type="range"
                    min="-12"
                    max="12"
                    step="1"
                    value={selectedChannel.pitch}
                    onChange={(event) =>
                      updateChannel(selectedChannel.id, (channel) => ({
                        ...channel,
                        pitch: Number(event.target.value),
                      }))
                    }
                  />

                  <div className="pitch-labels">
                    <span>-12</span>
                    <span>0</span>
                    <span>+12</span>
                  </div>
                </div>
              </div>

              <div className="pitch-total-readout">
                <span>Total Pitch</span>
                <strong>
                  {selectedChannel.pitch + selectedChannel.pitchFine > 0 ? "+" : ""}
                  {(selectedChannel.pitch + selectedChannel.pitchFine).toFixed(2)} st
                </strong>
              </div>
            </div>

            <WaveformCanvas
              key={`${selectedChannel.id}-${audioBufferVersion}`}
              buffer={selectedAudioBuffer}
              start={selectedChannel.audioStart}
              end={selectedChannel.audioEnd}
              duration={selectedChannel.audioDuration}
            />

            <div className="readout-grid">
              <div>
                <span>Start</span>
                <strong>{formatTime(selectedChannel.audioStart)}</strong>
              </div>
              <div>
                <span>End</span>
                <strong>{formatTime(selectedChannel.audioEnd)}</strong>
              </div>
              <div>
                <span>Length</span>
                <strong>{formatTime(selectedAudioLength)}</strong>
              </div>
            </div>

            <div className="slider-pair">
              <label>
                Start Trim
                <input
                  type="range"
                  min="0"
                  max={selectedChannel.audioDuration || 0}
                  step="0.001"
                  value={selectedChannel.audioStart}
                  disabled={!selectedAudioBuffer}
                  onChange={(event) =>
                    updateChannel(selectedChannel.id, (channel) => {
                      const nextStart = Math.min(
                        Number(event.target.value),
                        channel.audioEnd - 0.001
                      );

                      return {
                        ...channel,
                        audioStart: Math.max(0, nextStart),
                      };
                    })
                  }
                />
              </label>

              <label>
                End Trim
                <input
                  type="range"
                  min="0"
                  max={selectedChannel.audioDuration || 0}
                  step="0.001"
                  value={selectedChannel.audioEnd}
                  disabled={!selectedAudioBuffer}
                  onChange={(event) =>
                    updateChannel(selectedChannel.id, (channel) => {
                      const nextEnd = Math.max(
                        Number(event.target.value),
                        channel.audioStart + 0.001
                      );

                      return {
                        ...channel,
                        audioEnd: Math.min(channel.audioDuration, nextEnd),
                      };
                    })
                  }
                />
              </label>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Video Sample Editor</h3>
                <p>Preview Video Trim 버튼을 누르면 지정된 구간만 재생됩니다.</p>
              </div>

              <div className="button-group">
                <button
                  onClick={() => {
                    setSelectedVideoPreviewTrigger((value) => value + 1);

                    if (videoOutputMode === "mono") {
                      setActiveVideoChannelId(selectedChannel.id);
                      setMonoTrigger((value) => value + 1);
                    } else {
                      setSplitTriggers((previous) => ({
                        ...previous,
                        [selectedChannel.id]: (previous[selectedChannel.id] || 0) + 1,
                      }));
                    }
                  }}
                  disabled={!selectedChannel.videoUrl}
                >
                  Preview Video Trim
                </button>
                <button
                  onClick={() =>
                    updateChannel(selectedChannel.id, (channel) => ({
                      ...channel,
                      videoStart: 0,
                      videoEnd: channel.videoDuration,
                    }))
                  }
                  disabled={!selectedChannel.videoUrl}
                >
                  Reset Trim
                </button>
              </div>
            </div>

            <div className="channel-video-preview">
              <VideoCanvasPlayer
                channel={selectedChannel}
                triggerCount={selectedVideoPreviewTrigger}
              />
            </div>

            <div className="video-timeline">
              <div
                className="video-timeline-selection"
                style={{
                  left:
                    selectedChannel.videoDuration > 0
                      ? `${(selectedChannel.videoStart / selectedChannel.videoDuration) * 100}%`
                      : "0%",
                  width:
                    selectedChannel.videoDuration > 0
                      ? `${Math.max(
                          0,
                          ((selectedChannel.videoEnd - selectedChannel.videoStart) /
                            selectedChannel.videoDuration) *
                            100
                        )}%`
                      : "0%",
                }}
              />
              <span className="timeline-start">START</span>
              <span className="timeline-end">END</span>
            </div>

            <div className="readout-grid">
              <div>
                <span>Start</span>
                <strong>{formatTime(selectedChannel.videoStart)}</strong>
              </div>
              <div>
                <span>End</span>
                <strong>{formatTime(selectedChannel.videoEnd)}</strong>
              </div>
              <div>
                <span>Length</span>
                <strong>{formatTime(selectedVideoLength)}</strong>
              </div>
            </div>

            <div className="slider-pair">
              <label>
                Video Start
                <input
                  type="range"
                  min="0"
                  max={selectedChannel.videoDuration || 0}
                  step="0.001"
                  value={selectedChannel.videoStart}
                  disabled={!selectedChannel.videoUrl}
                  onChange={(event) =>
                    updateChannel(selectedChannel.id, (channel) => {
                      const nextStart = Math.min(
                        Number(event.target.value),
                        channel.videoEnd - 0.001
                      );

                      return {
                        ...channel,
                        videoStart: Math.max(0, nextStart),
                      };
                    })
                  }
                />
              </label>

              <label>
                Video End
                <input
                  type="range"
                  min="0"
                  max={selectedChannel.videoDuration || 0}
                  step="0.001"
                  value={selectedChannel.videoEnd}
                  disabled={!selectedChannel.videoUrl}
                  onChange={(event) =>
                    updateChannel(selectedChannel.id, (channel) => {
                      const nextEnd = Math.max(
                        Number(event.target.value),
                        channel.videoStart + 0.001
                      );

                      return {
                        ...channel,
                        videoEnd: Math.min(channel.videoDuration, nextEnd),
                      };
                    })
                  }
                />
              </label>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>Video FX</h3>
                <p>RGB Direct Control / Invert / VHS Noise / Pixelate</p>
              </div>

              <div className="button-group">
                <button
                  onClick={() =>
                    updateChannel(selectedChannel.id, (channel) => ({
                      ...channel,
                      videoFx: defaultVideoFx(),
                    }))
                  }
                >
                  Reset Video FX
                </button>
                <button
                  onClick={() =>
                    updateChannel(selectedChannel.id, (channel) => ({
                      ...channel,
                      videoFx: randomVideoFx(),
                    }))
                  }
                >
                  Random This Channel
                </button>
                <button
                  onClick={() =>
                    setChannels((previous) =>
                      previous.map((channel) => ({
                        ...channel,
                        videoFx: randomVideoFx(),
                      }))
                    )
                  }
                >
                  Random All
                </button>
              </div>
            </div>

            <div className="video-fx-layout">
              <div className="color-pad compact">
                <div
                  className="color-pad-preview"
                  style={{
                    background: `rgb(${Math.min(
                      255,
                      selectedChannel.videoFx.r * 1.25
                    )}, ${Math.min(
                      255,
                      selectedChannel.videoFx.g * 1.25
                    )}, ${Math.min(255, selectedChannel.videoFx.b * 1.25)})`,
                  }}
                />

                <button
                  className="color-pad-center"
                  onClick={() =>
                    updateChannel(selectedChannel.id, (channel) => ({
                      ...channel,
                      videoFx: {
                        ...channel.videoFx,
                        r: 100,
                        g: 100,
                        b: 100,
                      },
                    }))
                  }
                >
                  RGB Reset
                </button>
              </div>

              <div className="rgb-number-grid">
                {(["r", "g", "b"] as Array<"r" | "g" | "b">).map((key) => {
                  const label =
                    key === "r" ? "Red" : key === "g" ? "Green" : "Blue";

                  return (
                    <label className={`rgb-number-control ${key}`} key={key}>
                      <div>
                        <span>{label}</span>
                        <strong>{selectedChannel.videoFx[key]}%</strong>
                      </div>

                      <input
                        type="range"
                        min="0"
                        max="200"
                        step="1"
                        value={selectedChannel.videoFx[key]}
                        onChange={(event) =>
                          updateChannel(selectedChannel.id, (channel) => ({
                            ...channel,
                            videoFx: {
                              ...channel.videoFx,
                              [key]: Number(event.target.value),
                            },
                          }))
                        }
                      />

                      <input
                        type="number"
                        min="0"
                        max="200"
                        step="1"
                        value={selectedChannel.videoFx[key]}
                        onChange={(event) => {
                          const rawValue = Number(event.target.value);
                          const safeValue = Math.max(0, Math.min(200, rawValue));

                          updateChannel(selectedChannel.id, (channel) => ({
                            ...channel,
                            videoFx: {
                              ...channel.videoFx,
                              [key]: safeValue,
                            },
                          }));
                        }}
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="fx-grid">
              {(["invert", "glitch", "pixelate"] as Array<keyof VideoFx>).map(
                (key) => (
                  <label key={key}>
                    <span>{key === "glitch" ? "vhs noise" : key}</span>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={selectedChannel.videoFx[key]}
                      onChange={(event) =>
                        updateChannel(selectedChannel.id, (channel) => ({
                          ...channel,
                          videoFx: {
                            ...channel.videoFx,
                            [key]: Number(event.target.value),
                          },
                        }))
                      }
                    />
                    <strong>{selectedChannel.videoFx[key]}%</strong>
                  </label>
                )
              )}
            </div>
          </div>

          <div className="media-source-grid">
            <div className="source-box">
              <h3>Audio Source</h3>
              <p>{selectedChannel.audioName || "No audio source"}</p>

              <div className="button-group">
                {isRecordingSelected && recordingMode === "audio" ? (
                  <button onClick={stopRecording}>Stop Recording</button>
                ) : (
                  <button onClick={() => startRecording(selectedChannel.id, "audio")}>
                    Record Audio
                  </button>
                )}

                <label className="file-button">
                  Import Audio
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(event) => importAudio(selectedChannel.id, event)}
                  />
                </label>
              </div>

              {selectedChannel.audioUrl && (
                <audio controls src={selectedChannel.audioUrl} />
              )}
            </div>

            <div className="source-box">
              <h3>Video Source</h3>
              <p>{selectedChannel.videoName || "No video source"}</p>

              <div className="button-group">
                {isRecordingSelected && recordingMode === "video" ? (
                  <button onClick={stopRecording}>Stop Recording</button>
                ) : (
                  <button onClick={() => startRecording(selectedChannel.id, "video")}>
                    Record Video
                  </button>
                )}

                <label className="file-button">
                  Import Video
                  <input
                    type="file"
                    accept="video/*"
                    onChange={(event) => importVideo(selectedChannel.id, event)}
                  />
                </label>
              </div>
            </div>
          </div>

          {isRecordingSelected && recordingMode === "av" ? (
            <button className="record-av" onClick={stopRecording}>
              Stop Audio + Video Recording
            </button>
          ) : (
            <button
              className="record-av"
              onClick={() => startRecording(selectedChannel.id, "av")}
            >
              Record Audio + Video For {selectedChannel.name}
            </button>
          )}
        </section>
      </section>

      <RecordingPreviewMonitor
        stream={recordingPreviewStream}
        recordingMode={recordingMode}
        recordingChannelId={recordingChannelId}
      />

      <section className="floating-transport">
        <div className="floating-transport-left">
          <button
            className={isPlaying ? "active" : ""}
            onClick={startPlayback}
          >
            Play
          </button>
          <button onClick={stopPlayback}>Stop</button>
        </div>

        <div className="floating-transport-center">
          <span>
            BPM <strong>{bpm}</strong>
          </span>
          <span>
            Swing <strong>{swing}%</strong>
          </span>
          <span>
            Metro <strong>{metronomeOn ? "ON" : "OFF"}</strong>
          </span>
          <span>
            Step <strong>{currentStep + 1}/{STEP_COUNT}</strong>
          </span>
          <span>
            Video <strong>{videoOutputMode === "mono" ? "Mono" : "8 Split"}</strong>
          </span>
        </div>

        <div className="floating-transport-right">
          <button onClick={() => setIsMiniPreviewOpen((value) => !value)}>
            {isMiniPreviewOpen ? "Hide Mini Preview" : "Show Mini Preview"}
          </button>
          <button onClick={exportFinalAV} disabled={isExporting}>
            {isExporting ? "Exporting..." : "Export"}
          </button>
        </div>
      </section>

      {isMiniPreviewOpen && (
        <aside className={`floating-mini-preview size-${miniPreviewSize}`}>
          <div className="floating-mini-preview-header">
            <span>Mini Preview</span>

            <div className="mini-preview-size-buttons">
              {[100, 150, 200].map((size) => (
                <button
                  key={size}
                  className={miniPreviewSize === size ? "active" : ""}
                  onClick={() => setMiniPreviewSize(size as MiniPreviewSize)}
                >
                  {size}%
                </button>
              ))}
            </div>

            <button onClick={() => setIsMiniPreviewOpen(false)}>×</button>
          </div>

          <div className="floating-mini-preview-body">
            {videoOutputMode === "mono" ? (
              <VideoCanvasPlayer
                channel={previewChannel}
                triggerCount={monoTrigger}
              />
            ) : (
              <div className="floating-mini-split-grid">
                {channels.map((channel) => (
                  <VideoCanvasPlayer
                    key={channel.id}
                    channel={channel}
                    triggerCount={splitTriggers[channel.id] || 0}
                    label={channel.name}
                  />
                ))}
              </div>
            )}
          </div>
        </aside>
      )}
    </main>
  );
}

export default App;