# DAY 8 — APP COMMAND 40 ACCEPTANCE
## Professional Audio Mixer + Beat Engine

### 1. Architectural Overview & Objective
Command 40 delivers the **Professional Audio Mixer and Musical Beat Engine**. It provides multi-track audio summing, real-time VU and peak metering, dynamic sidechain ducking, studio DSP effects (EQ, compression, limiter, noise reduction, de-essing, normalization), and automated musical beat detection with timeline sync markers.

---

### 2. Multi-Track Audio Mixer Architecture

```
Track 1 (Dialogue)  ──► Gain/Pan ──► EQ/Comp ──► Voice Detect ──────┐
                                                                    ├──► Bus Summer ──► Master Limiter ──► Stereo Out
Track 2 (Music)     ──► Gain/Pan ──► Sidechain Ducking ◄────────────┤      (Limiter: -0.1 dBFS Ceiling)
                                                                    │
Track 3 (SFX/Foley) ──► Gain/Pan ──► Reverb/Limiter ────────────────┘
```

#### Strip Architecture per Track:
Every channel strip in `DesktopAudioPanel` / `MobileAudioSheet` features:
- **Track Header**: Identifier, track name, and color badge.
- **Stereo VU Meter**: Left/Right peak dBFS and RMS meters with clipping indicators (`MixerLevels`).
- **Volume Fader**: -$\infty$ dB to +12 dB with unity gain ($0\text{ dB}$) indicator.
- **Pan Pot**: Constant-power 3dB stereo panning ($-1.0$ Full Left to $+1.0$ Full Right).
- **Mute & Solo Exclusivity**: Soloing a track isolates it and mutes all non-solo tracks immediately.
- **FX Chain Slot**: Access to track-level EQ, compressor, and gate.
- **Keyframe Automation**: `AudioKeyframeTrack` enables automation curves for volume, pan, and filter sweeps over time.

---

### 3. Integrated Studio DSP Algorithms (`AudioDsp`)

1. **Parametric & 10-Band Graphic EQ**:
   - Direct Form II Transposed biquad filters (Robert Bristow-Johnson Audio EQ formulas).
   - Low-pass, high-pass (12dB/octave or 24dB/octave), peaking band, and shelf filters.
2. **Dynamic Range Compressor**:
   - Parametric threshold (-60 dB to 0 dB), compression ratio (1:1 to 20:1), attack (0.1 to 100 ms), release (10 to 1000 ms), and makeup gain.
3. **Master Peak Limiter**:
   - Lookahead brickwall limiter preventing digital clipping with user-defined true peak ceiling (default -0.1 dBFS).
4. **Noise Reduction (Noise Gate)**:
   - Dynamic threshold gate removing background room noise and hiss during pauses.
5. **De-Esser**:
   - Targeted high-frequency biquad notch filter (centered at 5 kHz - 8 kHz) attenuating harsh sibilance ("s", "sh", "t").
6. **De-Hummer**:
   - Ultra-narrow notch filter removing 50 Hz or 60 Hz electrical mains hum.
7. **Loudness Normalization**:
   - Automatically balances tracks to broadcast/streaming targets (e.g. -14 LUFS for YouTube/Spotify, -16 LUFS for podcasts).
8. **Sidechain Ducking**:
   - Smoothly attenuates background music beds (by -12 dB to -18 dB) when voiceover speech is detected, with configurable attack and release smoothing.

---

### 4. Musical Beat Engine & Timeline Synchronization

The `BeatDetector` and `AudioIntelligenceService` process audio waveforms to extract rhythmic transients:
- **Onset Detection**: Computes spectral flux across sliding frequency windows to identify percussive beat impacts.
- **BPM Estimation**: Analyzes inter-beat intervals to derive dominant tempo.
- **Beat Markers**: Emits `TimelineMarker` instances labeled with beat counts (e.g. `beat_1`, `beat_2`).
- **Beat Snapping**: Timeline playhead and clip boundaries magnetically snap to beat markers.
- **Beat Sync Editing**: Enables automated cutting, transition placement, and effect triggering on the musical beat.

---

### 5. Waveform Generation & Scrubbing
- **Peak Downsampling**: `AudioMixer.generateWaveformPeaks` downsamples raw PCM buffers into min/max/RMS values for 60 FPS timeline waveform visualization.
- **Hann-Windowed Scrubbing**: `AudioMixer.extractScrubBuffer` extracts 60ms Hann-windowed audio snippets during scrub seeking, delivering responsive auditory feedback without digital clicks or pops.

---

### 6. Automated Verification & Test Proof
Verified in automated test suites:
- `test/domain/audio/audio_intelligence_test.dart`:
  - Validates transient detection and `TimelineMarker` generation from synthetic drum pulses.
  - Validates sidechain ducking gain envelope during voiceover presence.
  - Validates multi-stage audio cleanup (de-hum, de-noise, de-esser, and loudness normalization).
  - Validates logarithmic audio spectrum frequency bin computation.
- `test/domain/audio_architecture_test.dart`:
  - Validates multi-track summing, constant-power panning law, solo exclusivity, and master limiter clipping prevention.
- `test/domain/timeline/nle_timeline_engine_test.dart`:
  - Validates timeline magnetic snapping to generated beat markers.

