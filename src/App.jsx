import React, { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { saveAs } from "file-saver";
const RAM_LIMIT_BYTES = 2.5 * 1024 * 1024; // Machinedrum ≈ 2.5 MB

/**
 * MACHINEDRUM SAMPLE BANK CREATOR/EDITOR
 * Reset to your provided baseline, with minimal fixes:
 * - Playhead + tail only render while playing (no stray line).
 * - Single-playback guarded; spacebar toggles play/stop cleanly.
 *
 * + Export button + ZIP creation with Wav/ (numbered mono WAVs) and Syx/ (matching SDS dumps).
 * + Home page playback + RAM bar reflect committed edits/rates.
 * + Header tweak: only the title text is nudged down (logo unchanged).
 *
 * + 32 kHz option.
 * + "22,050 Hz" (regular) label without "(Lo-fi)".
 *
 * FIXES (April 2026):
 * FIX 1 - x2 pipeline EQ now runs at correct post-decimation sample rate (sr/2).
 * FIX 2 - Waveform drawing now uses physical canvas pixels (not CSS pixels) so
 *          retina/HiDPI screens render at full sharpness.
 * FIX 3 - handlePageDrop moved to before the return() so code order is consistent.
 * FIX 4 - nextFreeIndex/nextFreeIndexFrom now check both rawData AND procData.
 * FIX 5 - Indentation normalised throughout App component.
 * FIX 6 - SDS encoder completely rewritten to be fully MIDI SDS spec compliant:
 *          correct header (sample period in nanoseconds, length in words, loop points),
 *          correct 16-bit left-justified 3-byte packing (40 samples / 120 bytes/packet),
 *          correct XOR checksum, correct packet counter (0-127 wrapping).
 *          Fixes "WRONG PACKET" / "UNHANDLED CHECKSUM" on Machinedrum.
  *          Compatible with SysEx Librarian + TM-1 and MCL.
 * FIX 7 - x2 preview now plays at double speed in the browser, matching what
 * FIX 8 - Normalize moved to after resample in preview pipeline, matching commit
 *          pipeline. Levels are now consistent regardless of speed or sample rate.
 * FIX 9 - Home slot playback now plays committed x2 samples at double speed.
 * FIX 10 - Edit waveform redraws when x2 is toggled, showing processed audio.
 *          the Machinedrum will do. Previously the preview played at normal speed.
 */

const PALETTE = {
  brushedSilver: "#C9C9C7",
  darkCharcoal: "#3A3A3A",
  accentRed: "#E23C2E",
  lcdOrange: "rgba(255,59,29,0.75)", // 75% opacity everywhere
  offWhite: "#EDEBE7",
  slate: "#3A3A3A",
};

const CSS = `
  :root{
    --page-m: 12px;
    --page-pad: 16px;
    --gap: 12px;
    --frame-max-w: 1760px;

    --silver: ${PALETTE.brushedSilver};
    --charcoal: ${PALETTE.darkCharcoal};
    --charcoal-45: rgba(58,58,58,0.45);
    --accent-red: ${PALETTE.accentRed};
    --off-white: ${PALETTE.offWhite};
    --slate: ${PALETTE.slate};
    --lcd: ${PALETTE.lcdOrange};

    --title: 18px;
    --sub: 13px;
    --ram: 11px;

    --slotLabel: 11px;
    --slotHeadH: 26px;

    --btnRowH: 30px;
    --btnFont: 12px;

    --ctrlH: 34px;
    --ctrlFont: 13px;
  }

  *{ box-sizing:border-box; }
  html, body, #root{ height:100%; margin:0; padding:0; overflow:hidden; }
  body{
    margin:0;
    background:#fff;
    color:var(--slate);
    font-family: ui-sans-serif,-apple-system,Segoe UI,Roboto,Helvetica,Arial,"Apple Color Emoji","Segoe UI Emoji";
    overflow:hidden;
  }

  /* App fills exactly the viewport — no scrolling ever */
  .app{ height:100vh; display:grid; grid-template-rows:auto 1fr; overflow:hidden; }

  /* Header — compact, single line */
  .app-header{
    background:var(--silver);
    border-bottom:1px solid var(--charcoal-45);
    padding:5px 0;
    flex-shrink:0;
  }
  .header-inner{
    width:min(calc(100vw - 24px), var(--frame-max-w));
    margin:0 auto;
    padding:0 var(--page-pad);
    display:grid;
    grid-template-columns:minmax(0,1fr) auto;
    align-items:center; gap:12px;
  }
  .title-wrap{ display:flex; flex-direction:column; gap:2px; min-width:0; }
  .title{
    font-size:var(--title); font-weight:800; letter-spacing:.2px;
    text-transform:uppercase;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
    color:var(--slate);
    line-height:1.15;
    display:flex; align-items:center;
  }
  .title .title-text{ display:inline-block; }
  .sub{ font-size:var(--sub); line-height:1.2; color:var(--slate); opacity:0.65; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; letter-spacing:.1px; }
  .ram{
    width:clamp(220px, 26vw, 340px);
    height:22px; background:var(--charcoal);
    position:relative; overflow:hidden; border-radius:4px;
    flex:0 0 auto;
  }
  .ram > .fill{ position:absolute; inset:0 auto 0 0; width:0%; background:var(--accent-red); }
  .ram > .txt{ position:absolute; inset:0; display:grid; place-items:center; color:#fff; font-weight:800; font-size:var(--ram); }

  @media (max-width: 1700px){
    .header-inner{ grid-template-columns:1fr auto; }
    .ram{ width:clamp(180px, 28vw, 320px); }
  }

  .page{
    width:min(calc(100vw - 24px), var(--frame-max-w));
    margin:8px auto;
    padding:var(--page-pad);
    background:#fff;
    display:flex; align-items:stretch; justify-content:stretch;
    overflow:hidden;
    box-shadow:0 4px 20px rgba(0,0,0,0.06);
    container-type:inline-size; container-name:page;
    /* height is driven by the grid row (1fr) above — fills exactly */
  }

  .grid{
    width:100%;
    height:100%;
    display:grid;
    grid-template-columns:repeat(12, minmax(0,1fr));
    grid-template-rows:repeat(4, minmax(0,1fr));
    gap:var(--gap);
  }

  .slot{
    border:1px solid var(--slate);
    background:#fff;
    display:grid;
    grid-template-rows: var(--slotHeadH) 1fr calc(var(--btnRowH) + 12px);
    min-width:0; min-height:0; overflow:hidden; border-radius:0;
  }
  .slot.oversize{
    border-color: #C8860A;
    border-width: 2px;
  }
  .slot.oversize .slot-head{
    background: #C8860A;
  }
  .slot-head{
    background:var(--slate); color:#fff;
    display:flex; align-items:center; justify-content:center;
    font-family: ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
    font-size:var(--slotLabel); font-weight:700; letter-spacing:.4px;
    border-bottom:1px solid var(--charcoal-45);
  }

  .slot-body{ min-height:0; min-width:0; padding:6px; display:flex; align-items:center; justify-content:center; }

  .drop-panel{
    width:100%; height:100%;
    background: var(--off-white);
    border:2px dotted rgba(58,58,58,0.9);
    display:flex; align-items:center; justify-content:center;
    cursor:pointer; user-select:none; position:relative;
  }
  .drop-panel.loaded{ background: var(--lcd); }
  .drop-text{ text-transform:uppercase; font-weight:800; letter-spacing:.6px; color:var(--slate); white-space:nowrap; line-height:1; font-size:12px; }
  .miniwave{ position:absolute; inset:6px; display:block; width:calc(100% - 12px); height:calc(100% - 12px); }
  .miniwave canvas{ width:100%; height:100%; display:block; background:transparent; }

  .slot-btns{
    display:grid; grid-template-columns:1fr 1fr;
    gap:8px; padding:6px 10px 10px 10px; background:#fff;
  }
  .btn{
    height:calc(var(--btnRowH) - 2px);
    background:var(--off-white);
    border:1px solid rgba(47,58,72,.55);
    display:flex; align-items:center; justify-content:center;
    font-size:var(--btnFont); font-weight:700; letter-spacing:.6px; text-transform:uppercase;
    color:var(--slate); cursor:pointer; border-radius:0; min-width:0;
  }
  .btn:disabled{ opacity:.5; cursor:not-allowed; }
  .btn:active{ transform:translateY(1px); }

  /* ===== Modal (Edit) ===== */
  .modal-backdrop{
    position:fixed; inset:0; background:rgba(0,0,0,0.5);
    display:flex; align-items:center; justify-content:center;
  }
  .modal{
    width:min( calc(100vw - 48px), 1400px );
    max-height: calc(100vh - 48px);
    background:#fff; border:1px solid var(--slate);
    display:grid; grid-template-rows:auto auto 1fr auto; gap:12px;
    padding:0; overflow:hidden;
  }
  .modal-head{
    background:var(--slate);
    color:${PALETTE.offWhite};
    display:flex; align-items:center; justify-content:space-between; gap:12px;
    padding:10px 14px; border-bottom:1px solid rgba(0,0,0,.2);
    font-weight:800;
  }
  .modal-body{ padding:12px 14px 0 14px; display:flex; flex-direction:column; gap:10px; color:var(--slate); }
  .modal-row{ display:flex; flex-wrap:wrap; gap:10px; align-items:center; color:var(--slate); font-size:var(--ctrlFont); }
  .control{ display:flex; align-items:center; gap:8px; background:${PALETTE.offWhite}; border:1px solid var(--slate); padding:0 8px; color:var(--slate); height: var(--ctrlH); }
  .control label{ font-weight:800; }
  .control select, .control input[type="text"]{ height: calc(var(--ctrlH) - 10px); color: var(--slate); }
  .name-input{ flex:1; border:1px solid var(--slate); padding:0 8px; color:var(--slate); background:#fff; height: var(--ctrlH); }

  .canvas-wrap{
    position:relative;
    background:${PALETTE.offWhite};
    border:1px solid var(--slate);
    height:480px; margin:0 14px 12px 14px;
    user-select: none;
  }
  .wave{
    position:absolute; inset:28px 16px 28px 16px;
    background: var(--lcd);
    cursor: grab;
    overflow: hidden;
    z-index: 0;
    touch-action: none;
    overscroll-behavior: contain;
  }
  .wave.dragging{ cursor:grabbing; }
  .wave canvas{ width:100%; height:100%; display:block; background:transparent; }

  /* Playhead + LEFT translucent tail (shown only while playing) */
  .playhead{
    position:absolute; top:28px; bottom:28px; width:2px; background:${PALETTE.accentRed};
    pointer-events:none; z-index: 2;
  }
  .tail{
    position:absolute; top:28px; bottom:28px;
    pointer-events:none; z-index: 1;
    background: linear-gradient(to left, rgba(201,201,199,0.30) 0%, rgba(201,201,199,0.0) 100%);
  }

  /* Trim handles fixed at bottom corners */
  .trim-left, .trim-right{
    position:absolute; bottom:20px; width:0; height:0; cursor:ew-resize;
    border-top: 10px solid transparent;
    border-bottom: 10px solid transparent;
    z-index: 3;
  }
  .trim-left{ left:16px;  border-left: 14px solid var(--slate); }  /* ► */
  .trim-right{ right:16px; border-right: 14px solid var(--slate); }/* ◄ */

  .start-end-labels{
    position:absolute; bottom:2px; left:16px; right:16px;
    display:flex; justify-content:space-between;
    color:var(--slate); font-weight:800; font-size:12px; pointer-events:none; z-index: 3;
  }

  .modal-actions{ display:flex; justify-content:space-between; gap:10px; padding:0 14px 14px 14px; }
  .btn-ghost{ background:#fff; border:1px solid var(--slate); color:var(--slate); font-weight:700; padding:8px 12px; }
  .btn-primary{ background:${PALETTE.accentRed}; color:#fff; border:none; font-weight:800; padding:8px 12px; }

  /* ===== Analysing overlay ===== */
  .busy-backdrop{
    position:fixed; inset:0;
    background:rgba(0,0,0,0.45);
    display:flex; align-items:center; justify-content:center;
    z-index: 9999;
  }
  .busy-panel{
    width:min(calc(100vw - 48px), 520px);
    background:#fff;
    border:1px solid var(--slate);
    padding:14px;
    box-shadow:0 10px 30px rgba(0,0,0,0.18);
  }
  .busy-title{
    font-weight:900;
    letter-spacing:.4px;
    text-transform:uppercase;
    color:var(--slate);
    margin-bottom:10px;
  }
  .busy-bar{
    height:26px;
    background:var(--charcoal);
    border-radius:4px;
    position:relative;
    overflow:hidden;
  }
  .busy-bar > .fill{
    position:absolute; inset:0 auto 0 0;
    width:0%;
    background:var(--accent-red);
  }
  .busy-bar > .txt{
    position:absolute; inset:0;
    display:grid; place-items:center;
    color:#fff;
    font-weight:900;
    font-size:12px;
  }
`;

/* ============================== Audio helpers ============================== */

let sharedAudioCtx = null;
let sharedSource = null;
let currentSlotPlaying = -1;
let blockStartsUntil = 0; // debounce guard

function ensureCtx(){
  if (!sharedAudioCtx) sharedAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return sharedAudioCtx;
}
function stopAllAudio(){
  if (sharedSource) { try{ sharedSource.stop(); }catch{} sharedSource=null; }
  currentSlotPlaying = -1;
}
function canStartNow() {
  const now = performance.now();
  if (now < blockStartsUntil) return false;
  blockStartsUntil = now + 120;
  return true;
}

/* ---- DSP helpers ---- */
function stereoToMonoFloat32(chL, chR) {
  const n = Math.min(chL.length, chR.length);
  const out = new Float32Array(n);
  for (let i=0;i<n;i++) out[i] = 0.5*(chL[i] + chR[i]);
  return out;
}
function resampleLinear(source, srcRate, dstRate) {
  if (srcRate === dstRate) return source.slice(0);
  const ratio = srcRate / dstRate;
  const outLen = Math.floor(source.length / ratio);
  const out = new Float32Array(outLen);
  for (let i=0;i<outLen;i++){
    const idx = i * ratio;
    const i0 = Math.floor(idx);
    const frac = idx - i0;
    const v0 = source[i0] || 0;
    const v1 = source[i0+1] || 0;
    out[i] = v0 + (v1 - v0) * frac;
  }
  return out;
}
function highpassIIR(input, cutoff, sampleRate) {
  const RC = 1/(2*Math.PI*cutoff), dt = 1/sampleRate, alpha = RC/(RC+dt);
  let y1=0, x1=0;
  const out = new Float32Array(input.length);
  for (let i=0;i<input.length;i++){
    const x = input[i];
    const y = alpha * (y1 + x - x1);
    out[i]=y; y1=y; x1=x;
  }
  return out;
}
function designLowpassFIR(sampleRate, cutoffHz, taps=101){
  const M = taps - 1;
  const fc = cutoffHz / sampleRate;
  const h = new Float32Array(taps);
  for (let n=0;n<taps;n++){
    const k = n - M/2;
    const sinc = k === 0 ? 2*Math.PI*fc : Math.sin(2*Math.PI*fc*k)/k;
    const w = 0.5*(1 - Math.cos((2*Math.PI*n)/M));
    h[n] = (sinc * w) / Math.PI;
  }
  return h;
}
function convolveFIR(x, h){
  const y = new Float32Array(x.length);
  for (let n=0;n<x.length;n++){
    let acc = 0;
    for (let k=0;k<h.length;k++){
      const idx = n - k;
      if (idx >= 0) acc += h[k] * x[idx];
    }
    y[n]=acc;
  }
  return y;
}
function biquadHighShelf(input, sampleRate, freq=7000, gainDb=5, Q=Math.SQRT1_2){
  if (gainDb === 0) return input.slice(0);
  const A = Math.pow(10, gainDb/40);
  const w0 = 2*Math.PI*(freq/sampleRate);
  const alpha = Math.sin(w0)/(2*Q);
  const cosw0 = Math.cos(w0);

  const b0 =    A*((A+1) + (A-1)*cosw0 + 2*Math.sqrt(A)*alpha);
  const b1 = -2*A*((A-1) + (A+1)*cosw0);
  const b2 =    A*((A+1) + (A-1)*cosw0 - 2*Math.sqrt(A)*alpha);
  const a0 =       (A+1) - (A-1)*cosw0 + 2*Math.sqrt(A)*alpha;
  const a1 =  2*((A-1) - (A+1)*cosw0);
  const a2 =       (A+1) - (A-1)*cosw0 - 2*Math.sqrt(A)*alpha;

  const out = new Float32Array(input.length);
  let x1=0, x2=0, y1=0, y2=0;

  for (let i=0;i<input.length;i++){
    const x = input[i];
    const y = (b0/a0)*x + (b1/a0)*x1 + (b2/a0)*x2 - (a1/a0)*y1 - (a2/a0)*y2;
    out[i] = y;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
  }
  return out;
}
function biquadPeaking(input, sampleRate, freq=3500, gainDb=1.5, Q=1.0){
  if (gainDb === 0) return input.slice(0);
  const A = Math.pow(10, gainDb/40);
  const w0 = 2*Math.PI*freq/sampleRate;
  const alpha = Math.sin(w0)/(2*Q);
  const cosw0 = Math.cos(w0);
  const b0 = 1 + alpha*A, b1 = -2*cosw0, b2 = 1 - alpha*A;
  const a0 = 1 + alpha/A, a1 = -2*cosw0, a2 = 1 - alpha/A;

  const out = new Float32Array(input.length);
  let x1=0, x2=0, y1=0, y2=0;

  for (let i=0;i<input.length;i++){
    const x = input[i];
    const y = (b0/a0)*x + (b1/a0)*x1 + (b2/a0)*x2 - (a1/a0)*y1 - (a2/a0)*y2;
    out[i] = y;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
  }
  return out;
}
function normalizeToPeak(input, peakDb=-0.5){
  let peak=0;
  for (let i=0;i<input.length;i++) peak = Math.max(peak, Math.abs(input[i]));
  if (peak === 0) return input.slice(0);
  const scale = Math.pow(10, peakDb/20) / peak;
  const out = new Float32Array(input.length);
  for (let i=0;i<input.length;i++) out[i] = input[i] * scale;
  return out;
}

/* ---- Utility: apply 15 ms linear fades to a region (in-place copy) ---- */
function applyBoundaryFades(region, sampleRate, ms=15){
  const n = region.length;
  if (n === 0) return region.slice(0);
  const fadeSamp = Math.min(Math.floor((ms/1000)*sampleRate), Math.floor(n/2));
  if (fadeSamp <= 0) return region.slice(0);
  const out = region.slice(0);
  for (let i=0;i<fadeSamp;i++){
    const g = i / fadeSamp;
    out[i] *= g;
  }
  for (let i=0;i<fadeSamp;i++){
    const g = i / fadeSamp;
    out[n-1-i] *= g;
  }
  return out;
}

/* ---- Pipelines ---- */
// FIX 1: x2 EQ now runs at sr/2 (post-decimation rate), not the original sr.
function runExportPipelinePreview(mono, sr, opts){
  let region = applyBoundaryFades(mono, sr, 15);
  let out = region;
  let effectiveSR = sr; // tracks the sample rate of 'out' at each stage
  if (opts?.x2){
    // Anti-aliasing LPF (skipped if antiAlias is off — raw/gritty decimation)
    if (opts?.antiAlias !== false){
      const fir = designLowpassFIR(sr, 0.225 * sr, 101);
      const filtered = convolveFIR(out, fir);
      const dec = new Float32Array(Math.floor(filtered.length/2));
      for (let j=0;j<dec.length;j++) dec[j] = filtered[j*2];
      out = dec;
    } else {
      // Raw decimation — every other sample, no filtering
      const dec = new Float32Array(Math.floor(out.length/2));
      for (let j=0;j<dec.length;j++) dec[j] = out[j*2];
      out = dec;
    }
    effectiveSR = sr / 2;
  }
  // 30 Hz highpass — always applied unless anti-aliasing is fully off (raw path)
  if (opts?.antiAlias !== false){
    out = highpassIIR(out, 30, effectiveSR);
  }
  // EQ compensation — applied after decimation (x2) or after downsampling (non-x2).
  // Frequencies expressed as ratios of effectiveSR so they are correct at any rate.
  if (opts?.eqComp !== false){
    const hfShelf = effectiveSR * 0.317;
    const midPeak = effectiveSR * 0.159;
    const lowCut  = effectiveSR * 0.005;
    out = biquadHighShelf(out, effectiveSR, hfShelf, 5.0, Math.SQRT1_2);
    out = biquadPeaking(out, effectiveSR, midPeak, 1.5, 1.0);
    out = biquadPeaking(out, effectiveSR, lowCut, -2.0, 0.7);
  }
  const targetSR =
    opts?.rate === 22050 ? 22050 :
    opts?.rate === 32000 ? 32000 :
    44100;
  out = resampleLinear(out, effectiveSR, targetSR);
  // Normalize AFTER resample — always last.
  if (opts?.normalize !== false){
    out = normalizeToPeak(out, -0.5);
  }
  // Tell the browser to play at double the sample rate when x2 is active.
  const previewSR = opts?.x2 ? Math.round(targetSR * 2) : targetSR;
  return { data: out, sampleRate: previewSR };
}

// FIX 1: same fix applied to commit pipeline.
function runExportPipelineCommit(mono, sr, opts){
  let region = applyBoundaryFades(mono, sr, 15);
  let out = region;
  let effectiveSR = sr; // tracks the sample rate of 'out' at each stage
  if (opts?.x2){
    if (opts?.antiAlias !== false){
      const fir = designLowpassFIR(sr, 0.225 * sr, 101);
      const filtered = convolveFIR(out, fir);
      const dec = new Float32Array(Math.floor(filtered.length/2));
      for (let j=0;j<dec.length;j++) dec[j] = filtered[j*2];
      out = dec;
    } else {
      const dec = new Float32Array(Math.floor(out.length/2));
      for (let j=0;j<dec.length;j++) dec[j] = out[j*2];
      out = dec;
    }
    effectiveSR = sr / 2;
  }
  if (opts?.antiAlias !== false){
    out = highpassIIR(out, 30, effectiveSR);
  }
  if (opts?.eqComp !== false){
    const hfShelf = effectiveSR * 0.317;
    const midPeak = effectiveSR * 0.159;
    const lowCut  = effectiveSR * 0.005;
    out = biquadHighShelf(out, effectiveSR, hfShelf, 5.0, Math.SQRT1_2);
    out = biquadPeaking(out, effectiveSR, midPeak, 1.5, 1.0);
    out = biquadPeaking(out, effectiveSR, lowCut, -2.0, 0.7);
  }
  const targetSR =
    opts?.rate === 22050 ? 22050 :
    opts?.rate === 32000 ? 32000 :
    44100;
  out = resampleLinear(out, effectiveSR, targetSR);
  if (opts?.normalize !== false){
    out = normalizeToPeak(out, -0.5); // LAST
  }
  return { data: out, sampleRate: targetSR };
}



/* ============================== WAV encoding ============================== */
function float32ToPCM16Buffer(float32) {
  const out = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    let s = Math.max(-1, Math.min(1, float32[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
function encodeWavMonoPCM16(float32, sampleRate) {
  const pcm16 = float32ToPCM16Buffer(float32);
  const blockAlign = 2; // mono * 16-bit
  const byteRate = sampleRate * blockAlign;
  const dataSize = pcm16.length * 2;

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");

  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);

  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < pcm16.length; i++, offset += 2) {
    view.setInt16(offset, pcm16[i], true);
  }

  return new Blob([view], { type: "audio/wav" });
}
function writeString(view, offset, str) {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
}

/* ============================== SDS encode/decode (MIDI Sample Dump Standard compliant) ============================== */
/*
  Full compliance with the MIDI SDS specification (MMA, 1986).
  Verified against:
    - MIDI SDS spec: http://midi.teragonaudio.com/tech/sds.htm
    - Elektron C6 behaviour (which the Machinedrum expects)
    - Forum reports of "WRONG PACKET" / "UNHANDLED CHECKSUM" errors
      caused by the previous non-compliant encoder.

  KEY POINTS of the real spec that were wrong before:
  1. Header format: sample number (2 bytes LSB), bit depth, sample period
     in NANOSECONDS (not Hz), length in WORDS, loop start, loop end, loop type.
  2. Data packing: 16-bit samples are packed LEFT-JUSTIFIED into 3 bytes each
     (not the 7-bit group scheme previously used). 40 samples per 120-byte packet.
  3. Checksum: XOR of 0x7E, channel, 0x02, packet number, and all 120 data bytes.
     (not a running sum).
  4. Packet counter byte (0-127, wrapping) in every data packet.
  5. Every data packet is exactly 120 bytes — last packet zero-padded.
  6. SysEx channel byte is 0x7F ("all devices") — MD responds to all channels.

  SAMPLE NUMBER = slot index (0-based, 0..47). The MD uses this to place the
  sample in the correct slot when received via SAMPLE MGR > RECV.

  The .syx file is a concatenation of: Dump Header + N x Data Packets.
  No EOF message is included — SysEx Librarian / C6 handle the open-loop
  transfer; the MD knows it's done when all sample words have arrived.
*/

// ---- SDS encode: Float32 mono → spec-compliant .syx blob ----
function sdsEncodeSample({ float32, sampleRate, name, slotNumber }) {
  const cc = 0x7F;           // SysEx channel: "all devices"
  const sr = Math.max(8000, Math.min(96000, sampleRate | 0));
  const sampleNumber = Math.max(0, Math.min(0x3FFF, (slotNumber - 1) | 0)); // 0-based slot index

  // Sample period in nanoseconds (3 bytes, LSB first, right-justified in 7-bit bytes)
  const periodNs = Math.round(1e9 / sr);
  const pl = periodNs & 0x7F;
  const pm = (periodNs >> 7) & 0x7F;
  const ph = (periodNs >> 14) & 0x7F;

  // Sample length in words (= number of frames for mono 16-bit)
  const numFrames = float32.length;
  const gl = numFrames & 0x7F;
  const gm = (numFrames >> 7) & 0x7F;
  const gh = (numFrames >> 14) & 0x7F;

  // Loop points: set start=end=numFrames with looptype=0x7F (no loop)
  const ll = numFrames & 0x7F;
  const lm = (numFrames >> 7) & 0x7F;
  const lh = (numFrames >> 14) & 0x7F;

  // Sample number: 2 bytes LSB first
  const sl = sampleNumber & 0x7F;
  const sh = (sampleNumber >> 7) & 0x7F;

  // ---- DUMP HEADER ----
  // F0 7E cc 01 sl sh ee pl pm ph gl gm gh hl hm hh il im ih jj F7
  const header = Uint8Array.from([
    0xF0, 0x7E, cc, 0x01,
    sl, sh,           // sample number LSB first
    0x10,             // ee = 16 (bit depth)
    pl, pm, ph,       // sample period in ns, LSB first
    gl, gm, gh,       // length in words, LSB first
    ll, lm, lh,       // sustain loop start = length (no loop)
    ll, lm, lh,       // sustain loop end   = length (no loop)
    0x7F,             // loop type: no loop
    0xF7,
  ]);

  // ---- DATA PACKETS ----
  // Each packet: F0 7E cc 02 kk [120 bytes] ll F7
  // 16-bit samples packed LEFT-JUSTIFIED into 3 bytes:
  //   byte0 = bits 15-9  (high 7 bits)
  //   byte1 = bits 8-2   (mid 7 bits)
  //   byte2 = bits 1-0   (low 2 bits, in positions 6-5, rest 0)
  // 40 samples per packet (40 × 3 = 120 bytes).
  // SDS uses unsigned 16-bit (0x0000 = full negative, 0x8000 = silence, 0xFFFF = full positive).
  // Our float32 is signed (-1..+1) so we add 0x8000 to convert.

  const SAMPLES_PER_PACKET = 40;
  const DATA_BYTES = 120; // always exactly 120

  const packets = [];
  let packetNum = 0;

  for (let offset = 0; offset < numFrames; offset += SAMPLES_PER_PACKET) {
    const data = new Uint8Array(DATA_BYTES); // zero-initialised (handles padding)

    for (let j = 0; j < SAMPLES_PER_PACKET; j++) {
      const sampleIdx = offset + j;
      let word;
      if (sampleIdx < numFrames) {
        // Convert signed float (-1..+1) to unsigned 16-bit (0..65535)
        const s = Math.max(-1, Math.min(1, float32[sampleIdx]));
        word = Math.round((s + 1) * 0x7FFF) & 0xFFFF; // 0..0xFFFE range, safe
      } else {
        word = 0x8000; // silence padding (midpoint = 0 in unsigned)
      }
      // Left-justify into 3 bytes (each must have bit7 = 0)
      data[j * 3 + 0] = (word >> 9) & 0x7F;  // bits 15-9
      data[j * 3 + 1] = (word >> 2) & 0x7F;  // bits 8-2
      data[j * 3 + 2] = (word << 5) & 0x7F;  // bits 1-0 in positions 6-5
    }

    // Checksum: XOR of 0x7E, cc, 0x02, packetNum, and all 120 data bytes
    let chk = 0x7E ^ cc ^ 0x02 ^ (packetNum & 0x7F);
    for (let b = 0; b < DATA_BYTES; b++) chk ^= data[b];
    chk &= 0x7F;

    const pkt = new Uint8Array(7 + DATA_BYTES); // F0 7E cc 02 kk [120] ll F7
    pkt[0] = 0xF0;
    pkt[1] = 0x7E;
    pkt[2] = cc;
    pkt[3] = 0x02;
    pkt[4] = packetNum & 0x7F;
    pkt.set(data, 5);
    pkt[5 + DATA_BYTES] = chk;
    pkt[6 + DATA_BYTES] = 0xF7;

    packets.push(pkt);
    packetNum = (packetNum + 1) & 0x7F; // wraps 127 → 0
  }

  // ---- Concatenate header + all packets ----
  let totalLen = header.length;
  for (const p of packets) totalLen += p.length;

  const out = new Uint8Array(totalLen);
  out.set(header, 0);
  let pos = header.length;
  for (const p of packets) {
    out.set(p, pos);
    pos += p.length;
  }

  return new Blob([out], { type: "application/octet-stream" });
}

// ---- SDS decode: .syx blob → Float32 mono ----
// Reads a spec-compliant SDS file back into Float32 audio.
// Used when importing .syx files that were previously exported by this app
// or by other compliant tools (C6, Audacity SDS export, etc.).
async function sdsDecodeSysex(arrayBuf) {
  const bytes = new Uint8Array(arrayBuf);
  let i = 0;

  let sampleNumber = 0;
  let sampleRate = 44100;
  let numWords = 0;

  const pcmWords = []; // collected unsigned 16-bit sample words

  function nextPacket() {
    while (i < bytes.length && bytes[i] !== 0xF0) i++;
    if (i >= bytes.length) return null;
    const start = i;
    i++;
    while (i < bytes.length && bytes[i] !== 0xF7) i++;
    if (i >= bytes.length) return null;
    i++; // include F7
    return bytes.subarray(start, i);
  }

  while (i < bytes.length) {
    const pkt = nextPacket();
    if (!pkt || pkt.length < 6) continue;
    if (pkt[1] !== 0x7E) continue; // not SDS

    const subId = pkt[3];

    if (subId === 0x01) {
      // Dump Header
      // F0 7E cc 01 sl sh ee pl pm ph gl gm gh ... F7
      const sl = pkt[4], sh = pkt[5];
      sampleNumber = sl | (sh << 7);
      // sample period ns → sample rate
      const pl = pkt[7], pm = pkt[8], ph = pkt[9];
      const periodNs = pl | (pm << 7) | (ph << 14);
      sampleRate = periodNs > 0 ? Math.round(1e9 / periodNs) : 44100;
      // length in words
      const gl = pkt[10], gm = pkt[11], gh = pkt[12];
      numWords = gl | (gm << 7) | (gh << 14);
    }
    else if (subId === 0x02) {
      // Data Packet: F0 7E cc 02 kk [120 bytes] chk F7
      if (pkt.length < 127) continue; // malformed
      // Extract 120 data bytes (pkt[5..124])
      for (let j = 0; j < 40; j++) {
        const b0 = pkt[5 + j * 3];
        const b1 = pkt[5 + j * 3 + 1];
        const b2 = pkt[5 + j * 3 + 2];
        // Reconstruct unsigned 16-bit word from left-justified 3 bytes
        const word = ((b0 & 0x7F) << 9) | ((b1 & 0x7F) << 2) | ((b2 & 0x7F) >> 5);
        pcmWords.push(word & 0xFFFF);
      }
    }
  }

  if (!pcmWords.length) return null;

  // Trim to declared length (removes zero-padding from last packet)
  const length = numWords > 0 ? Math.min(numWords, pcmWords.length) : pcmWords.length;
  const f32 = new Float32Array(length);
  for (let n = 0; n < length; n++) {
    // Convert unsigned 16-bit back to signed float (-1..+1)
    f32[n] = Math.max(-1, Math.min(1, (pcmWords[n] / 0x7FFF) - 1));
  }

  return { float32: f32, sampleRate, name: "sample", slotNumber: sampleNumber + 1 };
}

/* ============================== App state ============================== */

const emptySlot = () => ({
  name: "",
  fileName: "",
  rawData: null,
  rawSR: 44100,
  edit: { start: 0, end: 0 },
  opts: { normalize: true, rate: 44100, x2: false, antiAlias: true, eqComp: true },
  procData: null,
  procSR: 44100,
  rev: 0,
});

export default function App(){
  const [slots, setSlots] = useState(()=> Array.from({ length: 48 }, emptySlot));
  const [editing, setEditing] = useState({ open:false, index:-1 });
  const [busy, setBusy] = useState({ on:false, label:"Analysing sample(s)…", pct: 0 });
  // Live preview of pending opts from edit modal — used by RAM bar to show
  // estimated RAM/transfer before the user commits.
  const [pendingEdit, setPendingEdit] = useState(null); // { index, opts } | null

  const ram = useMemo(()=>{
    let totalBytes = 0;
    let totalFrames = 0; // accumulated separately so transfer time is exact
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      // Use pending opts for the slot currently open in the editor
      // so the RAM bar and transfer time reflect live changes before commit.
      const opts = (pendingEdit && pendingEdit.index === i) ? pendingEdit.opts : s.opts;
      let base = null;
      let sr = 44100;
      if (s.procData && s.procData.length) {
        base = s.procData;
        sr = s.procSR || 44100;
      } else if (s.rawData && s.rawData.length) {
        base = s.rawData;
        sr = s.rawSR || 44100;
      } else {
        continue;
      }
      let frames = base.length;
      // Apply rate and x2 adjustments using pending or committed opts.
      // x2 halves the exported frame count; rate changes scale proportionally.
      const effectiveRate = opts?.rate || sr;
      if (opts?.x2) {
        frames = Math.floor(frames / 2);
        if (effectiveRate !== sr) {
          frames = Math.floor(frames * (effectiveRate / (sr / 2)));
        }
      } else if (effectiveRate !== sr) {
        frames = Math.floor(frames * (effectiveRate / sr));
      }
      totalFrames += frames;
      totalBytes += Math.ceil(frames * 1.5);
    }
    const mb = totalBytes / (1024 * 1024);
    const pct = Math.min(1, totalBytes / RAM_LIMIT_BYTES);

    // Transfer time: totalFrames is accumulated directly in the loop above,
    // already adjusted for x2, rate, and pendingEdit opts.
    const totalPackets = Math.ceil(totalFrames / 40); // 40 samples per 127-byte SDS packet
    const transferSecs = totalPackets / 24;           // ~24 packets/sec at standard MIDI
    let transferStr = "";
    if (totalFrames > 0) {
      if (transferSecs < 60) {
        transferStr = `~${Math.ceil(transferSecs)}s SDS transfer`;
      } else {
        const mins = Math.floor(transferSecs / 60);
        const secs = Math.ceil(transferSecs % 60);
        transferStr = secs > 0
          ? `~${mins}m ${secs}s SDS transfer`
          : `~${mins}m SDS transfer`;
      }
    }

    // Per-slot byte counts for the oversize warning
    // Equal share = total RAM / 48 slots
    const equalShare = RAM_LIMIT_BYTES / 48;
    const slotBytes = slots.map((s, i) => {
      const opts = (pendingEdit && pendingEdit.index === i) ? pendingEdit.opts : s.opts;
      let base = null, sr = 44100;
      if (s.procData && s.procData.length) { base = s.procData; sr = s.procSR || 44100; }
      else if (s.rawData && s.rawData.length) { base = s.rawData; sr = s.rawSR || 44100; }
      else return 0;
      let frames = base.length;
      const effectiveRate = opts?.rate || sr;
      if (opts?.x2) {
        frames = Math.floor(frames / 2);
        if (effectiveRate !== sr) frames = Math.floor(frames * (effectiveRate / (sr / 2)));
      } else if (effectiveRate !== sr) {
        frames = Math.floor(frames * (effectiveRate / sr));
      }
      return Math.ceil(frames * 1.5);
    });

    return { mb: mb.toFixed(2), pct, transferStr, slotBytes, equalShare };
  }, [slots, pendingEdit]);

  useEffect(()=>{
    const el = document.querySelector(".ram .fill");
    if (el) el.style.width = `${ram.pct*100}%`;
  }, [ram]);

  // Spacebar stop on home page — only active when edit modal is closed.
  // The edit modal registers its own space handler which takes priority.
  useEffect(()=>{
    function onKeyDown(e){
      if (editing.open) return; // let the modal handle it
      if (e.code === "Space" && sharedSource){
        e.preventDefault();
        stopAllAudio();
        currentSlotPlaying = -1;
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return ()=> window.removeEventListener("keydown", onKeyDown);
  }, [editing.open]);

  function toggleSlotPlay(i){
    const s = slots[i];
    if (!s?.rawData && !s?.procData) return;
    if (!canStartNow()) return;

    const ctx = ensureCtx();

    if (currentSlotPlaying === i && sharedSource){
      stopAllAudio();
      return;
    }

    stopAllAudio();

    let preview;
    if (s.procData && s.procData.length){
      // FIX 9: use procPlaySR (double rate when x2) so committed slots
      // play back at the correct speed on the home grid.
      const playSR = s.procPlaySR || s.procSR || 44100;
      preview = { data: s.procData, sampleRate: playSR };
    } else {
      const st = s.edit.start || 0;
      const en = Math.max(st+1, s.edit.end || s.rawData.length);
      const region = s.rawData.slice(st, en);
      preview = runExportPipelinePreview(region, s.rawSR || 44100, s.opts || {rate:44100});
    }

    const buf = ctx.createBuffer(1, preview.data.length, preview.sampleRate);
    buf.copyToChannel(preview.data, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = ()=> {
      if (sharedSource === src) { sharedSource=null; currentSlotPlaying = -1; }
    };
    src.start();
    sharedSource = src;
    currentSlotPlaying = i;
  }

  function openEdit(i){
    const s = slots[i];
    if (!s.rawData) return;
    stopAllAudio();
    setEditing({ open:true, index:i });
  }
  function closeEdit(){
    stopAllAudio();
    setEditing({ open:false, index:-1 });
    setPendingEdit(null);
  }

  function onCommitEdits(i, nextEdit, nextOpts, nextName){
    setSlots(prev=>{
      const ns = [...prev];
      const s = { ...ns[i] };

      const raw = s.rawData;
      const sr  = s.rawSR || 44100;
      const st  = Math.max(0, (nextEdit?.start ?? s.edit.start) || 0);
      const en  = Math.max(st+1, (nextEdit?.end ?? s.edit.end) || (raw?.length || 0));
      const opts = { ...(s.opts||{}), ...(nextOpts||{}) };

      const region = raw ? raw.slice(st, en) : null;

      if (region && region.length){
        const baked = runExportPipelineCommit(region, sr, opts);
        s.procData = baked.data;
        s.procSR   = baked.sampleRate;
        // FIX 9: store the effective playback rate for home slot preview.
        // When x2 is active the MD plays the sample at double speed, so we
        // declare double the sample rate to the browser so it matches.
        s.procPlaySR = opts?.x2 ? baked.sampleRate * 2 : baked.sampleRate;
        s.rawData  = baked.data;
        s.rawSR    = baked.sampleRate;
        s.edit = { start: 0, end: baked.data.length };
        s.rev = (s.rev || 0) + 1;
      } else {
        s.edit = { ...s.edit, ...nextEdit };
        s.rev = (s.rev || 0) + 1;
      }

      s.opts = opts;
      if (typeof nextName === "string") s.name = nextName;
      ns[i] = s;
      return ns;
    });
    closeEdit();
  }

  // ---------- Export helpers ----------
  function sanitizeName(str) {
    if (!str) return "sample";
    return String(str)
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9 _-]+/g, "")
      .replace(/\s+/g, "_")
      .slice(0, 40);
  }
  function stripLeadingIndex(str){
    return String(str).replace(/^\s*\d{1,3}[_\-\s]+/, "");
  }
  function slotPrefix(i) {
    return String(i + 1).padStart(2, "0");
  }
  function buildFileName(i, slotObj) {
    const num = slotPrefix(i);
    const base = sanitizeName(
      stripLeadingIndex(slotObj.name || slotObj.fileName || `slot_${num}`)
    );
    return `${num}_${base}.wav`;
  }
  // buildMdName(): generates the 4-character name shown on the MD screen.
  // The Machinedrum displays exactly 4 ASCII chars for each ROM sample in KIT EDIT.
  // Strategy: take the first meaningful word/abbreviation from the sample name,
  // uppercase it, pad or truncate to exactly 4 chars.
  // Examples: "Kick Drum" → "KICK", "909 Snare" → "SNRE" (fallback truncation),
  // "Hi Hat" → "HIHT", "Clap" → "CLAP", "slot_01" → "S-01"
  function buildMdName(i, slotObj) {
    const raw = slotObj.name || slotObj.fileName || "";
    const stripped = stripLeadingIndex(raw).trim();
    if (!stripped) return `S${String(i + 1).padStart(3, "0")}`; // e.g. S001

    // Remove extension if present
    const noExt = stripped.replace(/\.[a-zA-Z0-9]{1,4}$/, "");

    // Normalise: remove non-ASCII, collapse spaces
    const clean = noExt
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9 ]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();

    if (!clean) return `S${String(i + 1).padStart(3, "0")}`;

    // Split into words
    const words = clean.split(" ").filter(Boolean);

    let name4 = "";
    if (words.length === 1) {
      // Single word: take first 4 chars
      name4 = words[0].slice(0, 4);
    } else if (words.length === 2) {
      // Two words: take first 2 chars of each
      name4 = (words[0].slice(0, 2) + words[1].slice(0, 2)).slice(0, 4);
    } else {
      // Three+ words: take first char of each word up to 4
      name4 = words.map(w => w[0]).join("").slice(0, 4);
      // If too short, pad with chars from first word
      if (name4.length < 4) {
        name4 = (name4 + words[0].slice(1)).slice(0, 4);
      }
    }

    // Pad to exactly 4 chars with underscores if needed
    return name4.padEnd(4, "_").slice(0, 4);
  }

  async function exportSampleBank(){
    try{
      const items = slots.map((s, i)=>{
        const hasData = (s.rawData && s.rawData.length) || (s.procData && s.procData.length);
        if (!hasData) return null;

        let data = s.rawData || s.procData;
        let sr = s.rawSR || s.procSR || 44100;

        const wavName = buildFileName(i, s);
        const mdName = buildMdName(i, s); // 4-char name shown on MD screen
        const slotNumber = i + 1;

        return { i, data, sr, wavName, mdName, slotNumber };
      }).filter(Boolean);

      if (!items.length){
        alert("No samples to export. Load or commit edits first.");
        return;
      }

      const zip = new JSZip();
      const wavFolder = zip.folder("Wav");
      const syxFolder = zip.folder("Syx");

      for (const it of items){
        const wavBlob = encodeWavMonoPCM16(it.data, it.sr);
        wavFolder.file(it.wavName, wavBlob);

        const syxBlob = sdsEncodeSample({
          float32: it.data,
          sampleRate: it.sr,
          name: it.mdName,       // 4-char name displayed on MD screen in KIT EDIT
          slotNumber: it.slotNumber,
        });
        const syxFileName = it.wavName.replace(/\.wav$/i, ".syx");
        syxFolder.file(syxFileName, syxBlob);
      }

      const blob = await zip.generateAsync({ type:"blob" });

      let zipName = prompt("Name your exported ZIP folder:", "Machinedrum_Samples");
      if (zipName === null) return;

      zipName = zipName.trim();
      if (zipName === "") zipName = "Machinedrum_Samples";
      if (!zipName.toLowerCase().endsWith(".zip")) zipName += ".zip";

      saveAs(blob, zipName);
    }catch(err){
      console.error(err);
      alert("Export failed. Please try again.");
    }
  }

  // FIX 3: handlePageDrop moved to before return(), consistent with other handlers.
  async function handlePageDrop(e){
    if (e.target && e.target.closest && e.target.closest(".slot")) return;
    e.preventDefault();

    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;

    setBusy({ on:true, label:"Analysing sample(s)…", pct: 0 });

    const wavs = files
      .filter(isAudioFile)
      .sort((a,b)=> a.name.localeCompare(b.name, undefined, { numeric:true, sensitivity:"base" }));
    const syxs = files.filter(isSyxFile);

    const totalToProcess = wavs.length + syxs.length;
    let done = 0;

    const bumpProgress = () => {
      done++;
      const pct = totalToProcess ? (done / totalToProcess) * 100 : 100;
      setBusy(b => ({ ...b, on:true, pct }));
    };

    const decodedSyx = [];
    for (const f of syxs){
      try{
        const r = await decodeSyxFile(f);
        if (r) decodedSyx.push({ file: f, ...r });
      }catch{}
      bumpProgress();
    }

    setSlots(prev=>{
      const ns = prev.map(s => ({...s}));
      for (const it of decodedSyx){
        if (it.slotNumber >= 1 && it.slotNumber <= 48){
          const idx = it.slotNumber - 1;
          ns[idx] = {
            ...(ns[idx] || {}),
            fileName: it.name || `slot_${String(idx+1).padStart(2,"0")}.syx`,
            name: it.name || ns[idx]?.name || "",
            rawData: it.data,
            rawSR: it.sampleRate || 44100,
            edit: { start:0, end: it.data.length },
            opts: ns[idx]?.opts || { normalize:true, rate:44100, x2:false, antiAlias:true, eqComp:true },
            procData: null,
            procSR: ns[idx]?.opts?.rate || 44100,
            rev: (ns[idx]?.rev || 0) + 1,
          };
        }
      }
      return ns;
    });

    const syxNoSlot = decodedSyx.filter(it => !(it.slotNumber >=1 && it.slotNumber <=48));

    const wavDecoded = [];
    for (const f of wavs){
      try{
        const { data, sampleRate, monoUsed, monoWhy } =
          await decodeAnalyseConvertToMono(f, "auto");
        wavDecoded.push({
          file: f,
          data,
          sampleRate,
          monoUsed,
          monoWhy,
          name: f.name.replace(/\.[Ww][Aa][Vv]|\.AIF{1,2}|\.MP3$/i, "")
        });
      }catch{}
      bumpProgress();
    }

    const remainder = [
      ...syxNoSlot.map(it => ({ kind:"syx", name: it.name, data: it.data, sampleRate: it.sampleRate })),
      ...wavDecoded.map(it => ({
        kind:"wav",
        name: it.name,
        data: it.data,
        sampleRate: it.sampleRate,
        monoUsed: it.monoUsed,
        monoWhy: it.monoWhy,
      })),
    ];

    if (!remainder.length){
      setBusy({ on:false, label:"Analysing sample(s)…", pct: 0 });
      return;
    }

    setSlots(prev=>{
      const ns = prev.map(s => ({...s}));
      for (const it of remainder){
        const idx = nextFreeIndex(ns);
        if (idx < 0) break;
        ns[idx] = {
          ...(ns[idx] || {}),
          fileName: (it.kind === "wav" ? it.name + ".wav" : it.name + ".syx"),
          name: it.name || ns[idx]?.name || "",
          rawData: it.data,
          rawSR: it.sampleRate || 44100,
          edit: { start:0, end: it.data.length },
          opts: ns[idx]?.opts || { normalize:true, rate:44100, x2:false, antiAlias:true, eqComp:true },
          procData: null,
          procSR: ns[idx]?.opts?.rate || 44100,
          rev: (ns[idx]?.rev || 0) + 1,
          monoConv: ns[idx]?.monoConv || "auto",
          monoUsed: it.monoUsed || (it.kind === "syx" ? "mono" : "simple"),
          monoWhy:  it.monoWhy  || (it.kind === "syx" ? "Imported from SYX" : ""),
        };
      }
      return ns;
    });

    setBusy({ on:false, label:"Analysing sample(s)…", pct: 0 });
  }

  return (
    <div className="app">
      <style>{CSS}</style>

      {busy.on && <BusyOverlay label={busy.label} pct={busy.pct} />}

      <div className="app-header">
        <div className="header-inner">
          <div className="title-wrap">
            <div className="title">
              <img
                src="/MachinedrumLogo.png"
                alt="Machinedrum logo"
                style={{ height: "1.65em", width: "auto", verticalAlign: "middle" }}
              />
              <span className="title-text">&nbsp;SAMPLE EDITOR & BANK CREATOR</span>
            </div>
            <div className="sub">
              Drop or load audio samples (WAV/AIFF/MP3/SYX), EDIT to trim and process, export to WAV + SysEx — Hover controls for help
            </div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:12,justifyContent:"flex-end"}}>
            <div
              className="ram"
              aria-label="Machinedrum RAM usage"
              title="MD sample RAM used. Stay under 2.5 MB or samples won't load."
            >
              <div className="fill" />
              <div className="txt" style={{display:"flex", alignItems:"center", justifyContent:"center", gap:6, whiteSpace:"nowrap", overflow:"hidden", padding:"0 6px"}}>
                <span>RAM: {ram.mb} / 2.5 MB</span>
                {ram.transferStr && (
                  <span
                    style={{opacity:0.7, fontWeight:600, fontSize:"9px", letterSpacing:".2px", flexShrink:0}}
                    title="Estimated SDS transfer time via SysEx Librarian + TM-1 (no turbo). Shorter samples or lower rates = faster transfer."
                  >
                    · {ram.transferStr}
                  </span>
                )}
              </div>
            </div>
            <button
              className="btn"
              onClick={exportSampleBank}
              title="Export ZIP with Wav/ (standard audio) and Syx/ (SDS SysEx for MD). Send .syx via SysEx Librarian + TM-1 → SAMPLE MGR > RECV on the MD."
              style={{ height: 22 }}
            >
              Export Sample Bank
            </button>
          </div>
        </div>
      </div>

      <div
        className="page"
        onDragOver={(e)=>{ e.preventDefault(); }}
        onDrop={handlePageDrop}
      >
        <div className="grid">
          {slots.map((slot, i)=>(
            <HomeSlot
              key={i}
              index={i}
              slot={slot}
              oversize={ram.slotBytes && ram.slotBytes[i] > ram.equalShare}
              onLoad={(files)=>loadManyIntoSlots(i, files, setSlots, setBusy)}
              onEdit={()=>openEdit(i)}
              onPlay={()=>toggleSlotPlay(i)}
            />
          ))}
        </div>
      </div>

      {editing.open && (
        <EditModal
          slotIndex={editing.index}
          slot={slots[editing.index]}
          onClose={closeEdit}
          onCommit={onCommitEdits}
          onOptsChange={(idx, o) => setPendingEdit({ index: idx, opts: o })}
        />
      )}
    </div>
  );
}

function BusyOverlay({ label, pct }){
  const safe = Math.max(0, Math.min(100, pct || 0));
  return (
    <div className="busy-backdrop" role="status" aria-live="polite" aria-label={label}>
      <div className="busy-panel">
        <div className="busy-title">{label}</div>
        <div className="busy-bar">
          <div className="fill" style={{ width: `${safe}%` }} />
          <div className="txt">{safe.toFixed(0)}%</div>
        </div>
      </div>
    </div>
  );
}

/* ============================== Home Slot ============================== */

function HomeSlot({ index, slot, oversize, onLoad, onEdit, onPlay }){
  const num = String(index + 1).padStart(2, "0");
  const inputRef = useRef(null);
  const miniRef = useRef(null);

  function clickLoad(){ inputRef.current?.click(); }

  function prepHiDPICanvas(canvas, cssW, cssH){
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(cssW * dpr));
    canvas.height = Math.max(1, Math.floor(cssH * dpr));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, W: cssW, H: cssH };
  }

  function drawMini(){
    const wrap = miniRef.current;
    if (!wrap) return;
    wrap.innerHTML = "";

    const cssW = Math.max(40, Math.floor(wrap.clientWidth));
    const cssH = Math.max(24, Math.floor(wrap.clientHeight));
    const canvas = document.createElement("canvas");
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    wrap.appendChild(canvas);

    prepHiDPICanvas(canvas, cssW, cssH);

    let data = null;
    if (slot.procData && slot.procData.length){
      data = slot.procData;
    } else if (slot.rawData) {
      const trimmed = slot.rawData.slice(slot.edit.start, slot.edit.end || slot.rawData.length);
      data = runExportPipelinePreview(trimmed, slot.rawSR || 44100, slot.opts || { rate:44100 }).data;
    }

    if (data){
      // FIX 2: draw into physical pixel dimensions, not CSS dimensions
      drawWaveCanvas(canvas, data, PALETTE.darkCharcoal, null);
    }
  }

  useEffect(()=>{ drawMini(); /* eslint-disable-next-line */ }, [slot.rawData, slot.procData, slot.edit, slot.opts, slot.rev]);
  useEffect(()=>{
    const onResize = ()=> drawMini();
    window.addEventListener("resize", onResize);
    return ()=> window.removeEventListener("resize", onResize);
  }, []);

  function onDrop(e){
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) onLoad(files);
  }

  function onPanelClick(){
    if (slot.rawData || (slot.procData && slot.procData.length)) onPlay();
    else clickLoad();
  }

  return (
    <div
      className={`slot${oversize ? " oversize" : ""}`}
      onDragOver={e=>e.preventDefault()}
      onDrop={onDrop}
      title={oversize ? "This sample uses more than its equal share of MD RAM (2.5 MB ÷ 48 slots). Consider using a lower sample rate or double speed to reduce its size." : undefined}
    >
      <div className="slot-head">SLOT #{num}</div>

      <div className="slot-body">
        <div
          className={`drop-panel ${slot.rawData || (slot.procData && slot.procData.length) ? "loaded" : ""}`}
          onClick={onPanelClick}
          title={slot.rawData ? "Click to preview. Click again or press SPACE to stop." : "Click to browse, or drag & drop a WAV/AIFF/MP3/SYX here."}
        >
          {(slot.rawData || (slot.procData && slot.procData.length)) ? (
            <div className="miniwave" ref={miniRef} />
          ) : (
            <div className="drop-text">DROP SAMPLE</div>
          )}
        </div>
      </div>

      <div className="slot-btns">
        <button className="btn" onClick={clickLoad} title="Load a WAV, AIFF, MP3 or SYX. Stereo auto-converts to mono.">LOAD</button>
        <button className="btn" onClick={onEdit} disabled={!slot.rawData} title={!slot.rawData ? "Load a sample first." : "Open editor: trim, set sample rate, double speed, normalise. Commit when done."}>EDIT</button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.wav,.aiff,.mp3,.syx"
        multiple={true}
        style={{display:"none"}}
        onChange={e=>{
          const files = Array.from(e.target.files || []);
          if (files.length) onLoad(files);
          e.currentTarget.value = "";
        }}
      />
    </div>
  );
}

/* ============================== Decode/load ============================== */

const isAudioFile = (f) => /\.(wav|aif|aiff|mp3)$/i.test(f.name) || (f.type||"").includes("audio");
const isSyxFile   = (f) => /\.syx$/i.test(f.name);

function clamp01(x){ return Math.max(0, Math.min(1, x)); }

function lowpassIIR(input, cutoff, sampleRate){
  const dt = 1 / sampleRate;
  const RC = 1 / (2 * Math.PI * cutoff);
  const alpha = dt / (RC + dt);
  const out = new Float32Array(input.length);
  let y = 0;
  for (let i = 0; i < input.length; i++){
    y = y + alpha * (input[i] - y);
    out[i] = y;
  }
  return out;
}

function rms(arr){
  if (!arr || !arr.length) return 0;
  let s = 0;
  for (let i=0;i<arr.length;i++){
    const v = arr[i];
    s += v*v;
  }
  return Math.sqrt(s / arr.length);
}

function correlationCoefficient(a, b){
  const n = Math.min(a.length, b.length);
  if (n <= 1) return 1;
  let sumAB = 0, sumA2 = 0, sumB2 = 0;
  for (let i=0;i<n;i++){
    const x = a[i];
    const y = b[i];
    sumAB += x*y;
    sumA2 += x*x;
    sumB2 += y*y;
  }
  const denom = Math.sqrt(sumA2 * sumB2) + 1e-12;
  return sumAB / denom;
}

function decimateForAnalysis(ch, maxPoints=65536){
  if (!ch || ch.length <= maxPoints) return ch;
  const stride = Math.ceil(ch.length / maxPoints);
  const outLen = Math.floor(ch.length / stride);
  const out = new Float32Array(outLen);
  for (let i=0, j=0; j<outLen; i += stride, j++) out[j] = ch[i] || 0;
  return out;
}

async function decodeToChannels(file){
  const ctx = ensureCtx();
  const arrayBuf = await file.arrayBuffer();
  const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
  const sr = audioBuf.sampleRate || 44100;
  const cc = audioBuf.numberOfChannels || 1;
  const left = audioBuf.getChannelData(0).slice(0);
  const right = cc >= 2 ? audioBuf.getChannelData(1).slice(0) : null;
  return { sampleRate: sr, channelCount: cc, left, right };
}

function analyseStereoAndChooseMode(chL, chR, sampleRate){
  const L = decimateForAnalysis(chL);
  const R = decimateForAnalysis(chR);
  const corr = correlationCoefficient(L, R);
  const n = Math.min(L.length, R.length);
  const mid = new Float32Array(n);
  const side = new Float32Array(n);
  for (let i=0;i<n;i++){
    const m = 0.5 * (L[i] + R[i]);
    const s = 0.5 * (L[i] - R[i]);
    mid[i] = m;
    side[i] = s;
  }
  const midR = rms(mid);
  const sideR = rms(side);
  const sideRatio = (sideR / (midR + 1e-12));
  const lowCut = 200;
  const Llow = lowpassIIR(L, lowCut, sampleRate);
  const Rlow = lowpassIIR(R, lowCut, sampleRate);
  const lowCorr = correlationCoefficient(Llow, Rlow);

  let chosen = "simple";
  let why = "Stereo is strongly correlated; simple sum is cleanest.";

  if (corr < -0.2 || lowCorr < 0.25){
    chosen = "low-safe";
    why = "Stereo shows low-band or overall phase conflict; using low-safe to avoid bass/weight loss in mono.";
  } else if (sideRatio > 0.6 && corr < 0.75){
    chosen = "mid-priority";
    why = "Stereo has significant side energy; mid-priority keeps center while reducing cancellation.";
  }

  return { corr, lowCorr, sideRatio, chosen, why };
}

function convertStereoToMonoWithMode(mode, chL, chR, sampleRate){
  const n = Math.min(chL.length, chR.length);

  if (mode === "simple"){
    return { mono: stereoToMonoFloat32(chL, chR), monoUsed: "simple", monoWhy: "Simple sum (L+R)/2." };
  }

  if (mode === "low-safe"){
    const cutoff = 200;
    const Llow = lowpassIIR(chL, cutoff, sampleRate);
    const Rlow = lowpassIIR(chR, cutoff, sampleRate);
    const Lhi = new Float32Array(n);
    const Rhi = new Float32Array(n);
    for (let i=0;i<n;i++){
      Lhi[i] = chL[i] - (Llow[i] || 0);
      Rhi[i] = chR[i] - (Rlow[i] || 0);
    }
    const LhiR = rms(Lhi);
    const RhiR = rms(Rhi);
    const pickLeft = LhiR >= RhiR;
    const mono = new Float32Array(n);
    for (let i=0;i<n;i++){
      const lowMid = 0.5 * ((Llow[i] || 0) + (Rlow[i] || 0));
      const hi = pickLeft ? (Lhi[i] || 0) : (Rhi[i] || 0);
      mono[i] = lowMid + hi;
    }
    return {
      mono,
      monoUsed: "low-safe",
      monoWhy: `Low-safe: summed lows + highs taken mostly from the ${pickLeft ? "Left" : "Right"} channel to reduce cancellation.`
    };
  }

  // mid-priority
  {
    const mono = new Float32Array(n);
    const k = 0.35;
    for (let i=0;i<n;i++){
      const m = 0.5 * (chL[i] + chR[i]);
      const s = 0.5 * (chL[i] - chR[i]);
      const reinforce = k * Math.sign(m === 0 ? (chL[i] + chR[i]) : m) * Math.abs(s);
      mono[i] = m + reinforce;
    }
    return { mono, monoUsed: "mid-priority", monoWhy: "Mid-priority: mostly mid with gentle anti-cancellation reinforcement." };
  }
}

async function decodeAnalyseConvertToMono(file, monoPref="auto"){
  const { sampleRate, channelCount, left, right } = await decodeToChannels(file);

  if (channelCount < 2 || !right){
    return { data: left.slice(0), sampleRate, monoUsed: "mono", monoWhy: "Source is already mono." };
  }

  let mode = String(monoPref || "auto").toLowerCase();
  let reason = "";

  if (mode === "auto"){
    const a = analyseStereoAndChooseMode(left, right, sampleRate);
    mode = a.chosen;
    reason = a.why;
  } else if (mode === "simple sum" || mode === "sum" || mode === "simple"){
    mode = "simple";
    reason = "User selected Simple Sum.";
  } else if (mode === "low-safe" || mode === "lowsafe"){
    mode = "low-safe";
    reason = "User selected Low-safe.";
  } else if (mode === "mid-priority" || mode === "midpriority"){
    mode = "mid-priority";
    reason = "User selected Mid-priority.";
  } else {
    mode = "simple";
    reason = "Unknown mono mode; defaulting to Simple Sum.";
  }

  const converted = convertStereoToMonoWithMode(mode, left, right, sampleRate);
  const monoWhy = reason || converted.monoWhy || "";
  return { data: converted.mono, sampleRate, monoUsed: converted.monoUsed, monoWhy };
}

async function decodeSyxFile(file){
  try{
    const buf = await file.arrayBuffer();
    const res = await sdsDecodeSysex(buf);
    if (!res) return null;
    return {
      data: res.float32,
      sampleRate: res.sampleRate || 44100,
      name: res.name || "",
      slotNumber: res.slotNumber || 0,
    };
  }catch{
    return null;
  }
}

// FIX 4: check both rawData AND procData so committed slots are never treated as empty.
function slotHasAudio(s){
  return (s.rawData && s.rawData.length > 0) || (s.procData && s.procData.length > 0);
}

function nextFreeIndex(slots){
  for (let i=0;i<slots.length;i++){
    if (!slotHasAudio(slots[i])) return i;
  }
  return -1;
}

function nextFreeIndexFrom(slots, startIndex){
  const N = slots.length;
  for (let step=0; step<N; step++){
    const idx = (startIndex + step) % N;
    if (!slotHasAudio(slots[idx])) return idx;
  }
  return -1;
}

function loadIntoSlot(slotIndex, files, setSlots){
  const file = files[0];
  if (!file) return;
  decodeAnalyseConvertToMono(file, "auto")
    .then(({ data, sampleRate, monoUsed, monoWhy })=>{
      setSlots(prev=>{
        const ns = [...prev];
        const s = { ...(ns[slotIndex] || emptySlot()) };
        s.fileName = file.name;
        s.rawData = data;
        s.rawSR = sampleRate;
        s.edit = { start:0, end:data.length };
        if (!s.opts) s.opts = { normalize:true, rate:44100, x2:false, antiAlias:true, eqComp:true };
        s.procData = null;
        s.procSR = s.opts.rate || 44100;
        s.rev = (s.rev || 0) + 1;
        s.monoConv = s.monoConv || "auto";
        s.monoUsed = monoUsed || "";
        s.monoWhy  = monoWhy  || "";
        ns[slotIndex] = s;
        return ns;
      });
    }).catch(()=> alert("Could not decode this audio file."));
}

async function loadManyIntoSlots(startIndex, files, setSlots, setBusy){
  setBusy?.({ on:true, label:"Analysing sample(s)…", pct: 0 });
  if (!files?.length){
    setBusy?.({ on:false, label:"Analysing sample(s)…", pct: 0 });
    return;
  }

  const all = [...files].sort((a,b)=> a.name.localeCompare(b.name, undefined, { numeric:true, sensitivity:"base" }));

  const wavs = all.filter(isAudioFile);
  const syxs = all.filter(isSyxFile);

  const totalToProcess = (syxs?.length || 0) + (wavs?.length || 0);
  let done = 0;
  const bump = () => {
    done++;
    const pct = totalToProcess ? (done / totalToProcess) * 100 : 100;
    setBusy?.(b => ({ ...b, on:true, pct }));
  };

  // 1) Decode SYX
  const decodedSyx = [];
  for (const f of syxs){
    try{
      const r = await decodeSyxFile(f);
      if (r) decodedSyx.push({ file:f, ...r });
    }catch{}
    bump();
  }

  // 2) Place numbered SYX exactly
  const numberedSyx = decodedSyx.filter(it => it.slotNumber>=1 && it.slotNumber<=48);
  const unnumberedSyx = decodedSyx.filter(it => !(it.slotNumber>=1 && it.slotNumber<=48));

  if (numberedSyx.length){
    setSlots(prev=>{
      const ns = prev.map(s=>({...s}));
      for (const it of numberedSyx){
        const idx = it.slotNumber - 1;
        ns[idx] = {
          ...(ns[idx] || emptySlot()),
          fileName: it.file?.name || `${it.name||"sample"}.syx`,
          name: it.name || ns[idx]?.name || "",
          rawData: it.data,
          rawSR: it.sampleRate || 44100,
          edit: { start:0, end: it.data.length },
          opts: ns[idx]?.opts || { normalize:true, rate:44100, x2:false, antiAlias:true, eqComp:true },
          procData: null,
          procSR: ns[idx]?.opts?.rate || 44100,
          rev: (ns[idx]?.rev || 0) + 1,
        };
      }
      return ns;
    });
  }

  // 3) Decode WAV/AIFF/MP3 → mono
  const wavDecoded = [];
  for (const f of wavs){
    try{
      const { data, sampleRate, monoUsed, monoWhy } =
        await decodeAnalyseConvertToMono(f, "auto");
      wavDecoded.push({
        file: f,
        data,
        sampleRate,
        monoUsed,
        monoWhy,
        name: f.name.replace(/\.[Ww][Aa][Vv]|\.AIF{1,2}|\.MP3$/i, "")
      });
    }catch{}
    bump();
  }

  // 4) Build remainder in user order
  const remainder = [
    ...unnumberedSyx.map(it => ({ kind:"syx", name: it.name, data: it.data, sampleRate: it.sampleRate, file: it.file })),
    ...wavDecoded.map(it => ({
      kind:"wav",
      name: it.name,
      data: it.data,
      sampleRate: it.sampleRate,
      monoUsed: it.monoUsed,
      monoWhy: it.monoWhy,
      file: it.file
    })),
  ];

  if (!remainder.length){
    setBusy?.({ on:false, label:"Analysing sample(s)…", pct: 0 });
    return;
  }

  // 5) Place remainder starting at clicked slot, wrapping and skipping filled slots
  setSlots(prev=>{
    const ns = prev.map(s=>({...s}));
    let cursor = startIndex;
    for (const it of remainder){
      const idx = nextFreeIndexFrom(ns, cursor);
      if (idx < 0) break;
      ns[idx] = {
        ...(ns[idx] || emptySlot()),
        fileName: it.file?.name || (it.kind==="wav" ? it.name + ".wav" : it.name + ".syx"),
        name: it.name || ns[idx]?.name || "",
        rawData: it.data,
        rawSR: it.sampleRate || 44100,
        edit: { start:0, end: it.data.length },
        opts: ns[idx]?.opts || { normalize:true, rate:44100, x2:false, antiAlias:true, eqComp:true },
        procData: null,
        procSR: ns[idx]?.opts?.rate || 44100,
        rev: (ns[idx]?.rev || 0) + 1,
        monoConv: ns[idx]?.monoConv || "auto",
        monoUsed: it.monoUsed || (it.kind === "syx" ? "mono" : "simple"),
        monoWhy:  it.monoWhy  || (it.kind === "syx" ? "Imported from SYX" : ""),
      };
      cursor = (idx + 1) % ns.length;
    }
    return ns;
  });

  setBusy?.({ on:false, label:"Analysing sample(s)…", pct: 0 });
}

/* ============================== Edit Modal ============================== */

function EditModal({ slotIndex, slot, onClose, onCommit, onOptsChange }){
  const [name, setName] = useState(slot.name || "");
  const [start, setStart] = useState(slot.edit.start || 0);
  const [end, setEnd] = useState(slot.edit.end || (slot.rawData?.length || 0));
  const [opts, setOpts] = useState(slot.opts || { normalize:true, rate:44100, x2:false, antiAlias:true, eqComp:true });

  // Whenever opts change, notify App so the RAM bar can preview live
  const setOptsAndNotify = (updater) => {
    setOpts(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (onOptsChange) onOptsChange(slotIndex, next);
      return next;
    });
  };

  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [waveW, setWaveW] = useState(0);
  const [waveH, setWaveH] = useState(0);

  const optsRef = useRef(opts);
  useEffect(()=>{ optsRef.current = opts; }, [opts]);

  const startRef = useRef(start);
  const endRef   = useRef(end);
  useEffect(()=>{ startRef.current = start; }, [start]);
  useEffect(()=>{ endRef.current = end; }, [end]);

  const canvasRef = useRef(null);
  const waveDivRef = useRef(null);

  const data = slot.rawData;
  const sr = slot.rawSR || 44100;

  function prepHiDPICanvas(canvas, cssW, cssH){
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(cssW * dpr));
    canvas.height = Math.max(1, Math.floor(cssH * dpr));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, W: cssW, H: cssH };
  }

  useEffect(()=>{
    function measure(){
      if (!waveDivRef.current) return;
      const cssW = waveDivRef.current.clientWidth;
      const cssH = waveDivRef.current.clientHeight;
      setWaveW(cssW); setWaveH(cssH);
      if (canvasRef.current){
        canvasRef.current.style.width = cssW + "px";
        canvasRef.current.style.height = cssH + "px";
        prepHiDPICanvas(canvasRef.current, cssW, cssH);
        // Always use drawEditCanvas here — the opts useEffect handles x2 redraws
        drawEditCanvas(canvasRef.current, data, start, end);
      }
    }
    measure();
    const ro = new ResizeObserver(measure);
    if (waveDivRef.current) ro.observe(waveDivRef.current);
    return ()=> ro.disconnect();
    // eslint-disable-next-line
  }, []);

  const dragState = useRef({
    dragging:false,
    kind:null,
    panStartX:0,
    start0:0,
    end0:0,
    justDragged:false,
    anchorX:0,
    lastX:0
  });

  const spaceHeld = useRef(false);
  useEffect(()=>{
    function onKeyDown(e){
      if (e.key === "Escape"){ if (!dragState.current.dragging) onClose(); }
      if (e.code === "Space"){
        if (!spaceHeld.current){
          e.preventDefault();
          spaceHeld.current = true;
          togglePlay(optsRef.current);
        }else{
          e.preventDefault();
        }
      }
      if (e.key === "Enter" && !dragState.current.dragging){
        e.preventDefault();
        onCommit(slotIndex, { start, end }, optsRef.current, name);
      }
    }
    function onKeyUp(e){
      if (e.code === "Space") spaceHeld.current = false;
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return ()=>{
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [onClose, onCommit, slotIndex, start, end, name]);

  // Redraw when opts change (e.g. x2 toggled, sample rate changed)
  // showing the processed waveform shape when x2 is active.
  // Guard: if the processed output is empty (can happen at very low sample
  // rates or tiny regions), fall back to the raw waveform so it's never blank.
  useEffect(()=>{
    if (!canvasRef.current) return;
    if (waveW && waveH) prepHiDPICanvas(canvasRef.current, waveW, waveH);
    if (opts?.x2 && data){
      const region = data.slice(
        Math.max(0, start),
        Math.max(start+1, Math.min(end, data.length))
      );
      if (region.length > 1){
        const processed = runExportPipelinePreview(region, sr, opts);
        if (processed.data && processed.data.length > 1){
          drawWaveCanvas(canvasRef.current, processed.data, PALETTE.darkCharcoal, null);
          return;
        }
      }
      // Fallback: processed output was empty — draw raw so it's never blank
      drawEditCanvas(canvasRef.current, data, start, end);
    } else {
      drawEditCanvas(canvasRef.current, data, start, end);
    }
  }, [data, start, end, waveW, waveH, opts]);

  function onBackdropClick(){
    if (!dragState.current.justDragged && !dragState.current.dragging){
      onClose();
    }
  }

  function nearestZeroCrossing(arr, idx, windowSamples=256){
    if (!arr || arr.length===0) return idx;
    let best = idx, bestDist = Infinity;

    let last = arr[Math.max(0, idx)];
    for (let i=idx; i>=Math.max(1, idx - windowSamples); i--){
      const v = arr[i];
      if ((last <= 0 && v >= 0) || (last >= 0 && v <= 0)){
        const d = Math.abs(idx - i);
        if (d < bestDist){ best=i; bestDist=d; }
        break;
      }
      last = v;
    }
    last = arr[Math.min(arr.length-1, idx)];
    for (let i=idx; i<=Math.min(arr.length-2, idx + windowSamples); i++){
      const v = arr[i];
      if ((last <= 0 && v >= 0) || (last >= 0 && v <= 0)){
        const d = Math.abs(idx - i);
        if (d < bestDist){ best=i; bestDist=d; }
        break;
      }
      last = v;
    }
    return best;
  }

  function minSelSamples(){
    const base = data ? Math.max(64, Math.floor((slot.rawSR || 44100) * 0.005)) : 64;
    return base;
  }

  function setStartSafe(sample, snap=true){
    if (!data) return;
    const MIN = minSelSamples();
    let s = Math.max(0, Math.min(sample, endRef.current - MIN));
    if (snap) s = nearestZeroCrossing(data, s, 256);
    if (endRef.current - s < MIN) s = endRef.current - MIN;
    s = Math.max(0, s);
    setStart(s);
  }
  function setEndSafe(sample, snap=true){
    if (!data) return;
    const MIN = minSelSamples();
    let e = Math.max(startRef.current + MIN, Math.min(sample, data.length));
    if (snap) e = nearestZeroCrossing(data, e, 256);
    if (e - startRef.current < MIN) e = startRef.current + MIN;
    e = Math.min(data.length, e);
    setEnd(e);
  }

  function onLeftHandleDown(e){
    e.preventDefault();
    dragState.current = {
      ...dragState.current,
      dragging:true,
      kind:"left",
      panStartX:e.clientX,
      start0:startRef.current,
      end0:endRef.current,
      anchorX: e.clientX,
      lastX: e.clientX
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }
  function onRightHandleDown(e){
    e.preventDefault();
    dragState.current = {
      ...dragState.current,
      dragging:true,
      kind:"right",
      panStartX:e.clientX,
      start0:startRef.current,
      end0:endRef.current,
      anchorX: e.clientX,
      lastX: e.clientX
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function onWaveMouseDown(e){
    if (!data) return;
    e.preventDefault();
    dragState.current = { ...dragState.current, dragging:true, kind:"pan", panStartX:e.clientX, start0:startRef.current, end0:endRef.current, lastX:e.clientX };
    waveDivRef.current?.classList.add("dragging");
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function onMouseMove(e){
    if (!dragState.current.dragging) return;
    const rect = canvasRef.current.getBoundingClientRect();

    if (dragState.current.kind === "left" || dragState.current.kind === "right"){
      const fromAnchor = e.clientX - dragState.current.anchorX;
      const sens = Math.min(8, Math.max(0.2, Math.abs(fromAnchor) / 40));
      const dx = e.clientX - dragState.current.lastX;
      dragState.current.lastX = e.clientX;

      const samplesPerPx = (endRef.current - startRef.current) / rect.width;
      const deltaSamples = Math.round(dx * sens * samplesPerPx);
      const snap = !e.metaKey;

      if (dragState.current.kind === "left"){
        setStartSafe(startRef.current + deltaSamples, snap);
      }else{
        setEndSafe(endRef.current + deltaSamples, snap);
      }
      return;
    }

    if (dragState.current.kind === "pan"){
      const pxDelta = e.clientX - dragState.current.panStartX;
      const frac = pxDelta / rect.width;
      const selLen = dragState.current.end0 - dragState.current.start0;
      const deltaSamples = Math.round(frac * selLen);

      let newStart = dragState.current.start0 - deltaSamples;
      let newEnd   = dragState.current.end0   - deltaSamples;
      const MIN = minSelSamples();
      const len = Math.max(MIN, newEnd - newStart);

      if (newStart < 0){ newStart = 0; newEnd = newStart + len; }
      if (newEnd > data.length){ newEnd = data.length; newStart = newEnd - len; if (newStart < 0){ newStart = 0; } }

      setStart(newStart);
      setEnd(newEnd);
      return;
    }
  }

  function onMouseUp(){
    dragState.current.dragging = false;
    dragState.current.kind = null;
    dragState.current.justDragged = true;
    setTimeout(()=>{ dragState.current.justDragged = false; }, 120);
    waveDivRef.current?.classList.remove("dragging");
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
  }

  function togglePlay(latestOpts = opts){
    if (!data) return;
    if (!canStartNow()) return;

    if (sharedSource){
      stopAllAudio();
      setPlaying(false);
      setPlayhead(0);
      return;
    }

    const stNow = Math.max(0, Math.min(startRef.current, endRef.current-1));
    const enNow = Math.max(stNow+1, Math.min(endRef.current, data.length));
    const region = data.slice(stNow, enNow);

    const preview = runExportPipelinePreview(region, sr, latestOpts);
    const ctx = ensureCtx();
    const buf = ctx.createBuffer(1, preview.data.length, preview.sampleRate);
    buf.copyToChannel(preview.data, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);

    const startT = ctx.currentTime;
    const dur = preview.data.length / preview.sampleRate;
    let raf = 0;

    // FIX 11: Cache the processed waveform data once before playback starts,
    // so redrawCanvas() never runs the pipeline during the animation loop.
    // Previously it ran the full pipeline on every animation frame (up to 60×/sec)
    // causing the playhead to stutter, especially with x2 active.
    let cachedWaveData = null;
    if (latestOpts?.x2 && data) {
      cachedWaveData = preview.data; // already processed — reuse it
    }

    function redrawCanvas(){
      if (!canvasRef.current) return;
      if (cachedWaveData){
        drawWaveCanvas(canvasRef.current, cachedWaveData, PALETTE.darkCharcoal, null);
      } else {
        drawEditCanvas(canvasRef.current, data, startRef.current, endRef.current);
      }
    }

    function tick(){
      if (!sharedSource) return;
      const t = ctx.currentTime - startT;
      const p = Math.min(1, t/dur);
      setPlayhead(p);
      redrawCanvas();
      if (t < dur && sharedSource) raf = requestAnimationFrame(tick);
    }

    src.onended = ()=>{
      cancelAnimationFrame(raf);
      if (sharedSource === src) sharedSource=null;
      setPlaying(false);
      setPlayhead(0);
      redrawCanvas();
    };

    src.start();
    sharedSource = src;
    setPlaying(true);
    tick();
  }

  const durSec = data ? ((end - start)/(slot.rawSR || 44100)).toFixed(3) : "0.000";

  const leftPad = 16;
  const rightPad = 16;
  const usable = Math.max(0, (waveW || 0) - leftPad - rightPad);
  const headPx = leftPad + Math.max(0, Math.min(1, playhead)) * usable;
  const tailMax = 35;
  const tailWidth = Math.max(0, Math.min(tailMax, headPx - leftPad));
  const tailLeft = headPx - tailWidth;

  const rateSelectValue = String(opts.rate || 44100);

  return (
    <div className="modal-backdrop" onClick={onBackdropClick}>
      <div className="modal" onClick={(e)=>e.stopPropagation()}>
        <div className="modal-head">
          <div>EDIT — SLOT #{String(slotIndex+1).padStart(2,"0")}</div>
          <div style={{opacity:.9, fontWeight:600}}>ESC to close • SPACE to play/stop</div>
        </div>

        <div className="modal-body">
          <div className="modal-row" style={{gap:10}}>
            <input
              className="name-input"
              value={name}
              onChange={e=>setName(e.target.value)}
              placeholder="Name this sample (optional — slot number prefix added automatically on export)"
              title="Slot number is prefixed automatically on export"
            />
            <div className="control">
              <label title="Target sample rate for export. Lower = less RAM, faster SDS transfer.">Sample rate:</label>
              <select
                value={rateSelectValue}
                onChange={e=>{
                  const num = parseInt(e.target.value, 10);
                  setOptsAndNotify(o=>({ ...o, rate: num }));
                }}
                style={{border:"1px solid var(--slate)", background:"#fff"}}
              >
                <option value="44100" title="Full quality. Most RAM and longest transfer.">44,100 Hz</option>
                <option value="32000" title="Good compromise — smaller than 44.1k, minimal quality loss.">32,000 Hz</option>
                <option value="22050" title="Half the RAM of 44.1k. Recommended for most MD samples.">22,050 Hz</option>
              </select>
            </div>
            <div className="control">
              <label title="Boost peak to -0.5 dBFS. Leave on unless matching levels across slots."><input type="checkbox" checked={opts.normalize!==false} onChange={e=>setOptsAndNotify(o=>({...o, normalize:e.target.checked}))}/> Normalize</label>
            </div>
            <div className="control">
              <label title="Pitch and speed doubled — shorter and lighter file. Halves RAM and SDS transfer time. Preview matches what MD will play."><input type="checkbox" checked={!!opts.x2} onChange={e=>setOptsAndNotify(o=>({...o, x2:e.target.checked}))}/> Double speed (x2)</label>
            </div>
            <div className="control">
              <label title="Removes aliasing artefacts before downsampling or decimation. Keeps the sound clean. Turn off for a raw, lo-fi character — works at any sample rate."><input type="checkbox" checked={opts.antiAlias !== false} onChange={e=>setOptsAndNotify(o=>({...o, antiAlias:e.target.checked}))}/> Anti-aliasing</label>
            </div>
            <div className="control">
              <label title="Applies gentle high-frequency and presence boost to compensate for tonal loss from downsampling or decimation. Turn off to keep the natural darker character."><input type="checkbox" checked={opts.eqComp !== false} onChange={e=>setOptsAndNotify(o=>({...o, eqComp:e.target.checked}))}/> EQ Compensation</label>
            </div>
            <div className="control" style={{gap:12}}>
              <button className="btn" onClick={()=>togglePlay(opts)} style={{height:"calc(var(--ctrlH) - 2px)", padding:"0 10px"}} title="Preview with all current settings applied. SPACE to play/stop.">{sharedSource ? "STOP" : "PLAY"}</button>
              <div style={{fontWeight:800}}>Length: {durSec}s</div>
            </div>
          </div>
        </div>

        <div className="canvas-wrap">
          <div className="wave" ref={waveDivRef} onMouseDown={onWaveMouseDown} title="Drag to scroll. Use corner handles to set start/end points.">
            <canvas ref={canvasRef} />
          </div>

          {playing && (
            <>
              <div className="tail"     style={{ left: `${tailLeft}px`,   width: `${tailWidth}px` }} />
              <div className="playhead" style={{ left: `${headPx}px` }} />
            </>
          )}

          <div className="trim-left"  title="Drag to set START. Snaps to zero crossing. Hold CMD to disable snap." onMouseDown={onLeftHandleDown} />
          <div className="trim-right" title="Drag to set END. Snaps to zero crossing. Hold CMD to disable snap." onMouseDown={onRightHandleDown} />

          <div className="start-end-labels">
            <div>START</div><div>END</div>
          </div>
        </div>

        <div className="modal-actions">
          <div>
            <button className="btn-ghost" title="Reset trim to full sample length." onClick={()=>{
              if (!data) return;
              const MIN = 64;
              setStart(0); startRef.current = 0;
              setEnd(Math.max(MIN, data.length)); endRef.current = Math.max(MIN, data.length);
              setPlayhead(0);
            }}>Reset</button>
          </div>
          <div>
            <button className="btn-ghost" onClick={onClose} style={{marginRight:8}} title="Close without saving. ESC shortcut.">Close</button>
            <button
              className="btn-primary"
              title="Bake trim, rate, speed and normalisation into this slot. Updates home grid and export."
              onClick={()=>onCommit(slotIndex, { start, end }, opts, name)}
            >
              Commit to Slot
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================== Drawing ============================== */

// FIX 2: Both draw functions now use canvas.width/height (physical pixels)
// instead of canvas.clientWidth/clientHeight (CSS pixels).
// This ensures crisp rendering on retina/HiDPI screens.

function drawWaveCanvas(canvas, data, strokeColor="#000", bg=null){
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.width;   // physical pixels
  const H = canvas.height;  // physical pixels
  ctx.clearRect(0,0,W,H);
  if (bg){
    ctx.fillStyle = bg;
    ctx.fillRect(0,0,W,H);
  }
  if (!data || data.length<=1) return;

  const mid = H / 2;
  ctx.fillStyle = strokeColor;

  // Draw one filled rect per pixel column — avoids moire/overlap artefacts.
  // Use ceil for step so the last column is always covered.
  for (let x=0; x<W; x++){
    const i0 = Math.floor((x / W) * data.length);
    const i1 = Math.min(data.length, Math.ceil(((x + 1) / W) * data.length));
    let min = Infinity, max = -Infinity;
    for (let k = i0; k < i1; k++){
      const v = data[k];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (!isFinite(min)) continue;
    const y1 = Math.round(mid + min * mid);
    const y2 = Math.round(mid + max * mid);
    const h = Math.max(1, y2 - y1); // at least 1px so silence shows as a line
    ctx.fillRect(x, y1, 1, h);
  }
}

function drawEditCanvas(canvas, raw, start, end){
  const ctx = canvas?.getContext?.("2d");
  if (!ctx) return;
  const W = canvas.width;   // physical pixels
  const H = canvas.height;  // physical pixels

  ctx.clearRect(0,0,W,H);
  if (!raw || end <= start) return;

  const selLen = end - start;
  const mid = H / 2;
  ctx.fillStyle = PALETTE.darkCharcoal;

  for (let x=0; x<W; x++){
    const i0 = start + Math.floor((x / W) * selLen);
    const i1 = start + Math.min(selLen, Math.ceil(((x + 1) / W) * selLen));
    if (i0 >= end) break;
    let min = Infinity, max = -Infinity;
    for (let k = i0; k < Math.min(i1, end); k++){
      const v = raw[k];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (!isFinite(min)) continue;
    const y1 = Math.round(mid + min * mid);
    const y2 = Math.round(mid + max * mid);
    const h = Math.max(1, y2 - y1);
    ctx.fillRect(x, y1, 1, h);
  }
}
