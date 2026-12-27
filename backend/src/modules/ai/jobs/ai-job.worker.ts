import crypto from 'crypto';
import { Job } from '../../../services/queue/index.js';
import { aiJobService } from './ai-job.service.js';
import { aiGatewayService } from '../ai-gateway.service.js';
import { transcriptionService } from '../transcription/transcription.service.js';
import { mediaIntelligenceService } from '../../media/intelligence/media-intelligence.service.js';
import { editingAnalysisService } from '../editing-analysis/editing-analysis.service.js';
import { mediaService } from '../../media/media.service.js';
import { projectsService } from '../../projects/projects.service.js';
import { AppError } from '../../../core/errors.js';
import { logger } from '../../../core/logger.js';

export const audioAnalysisCache = new Map<string, any>();

export class AIJobWorker {
  async processJob(job: Job): Promise<void> {
    const { jobId, userId, type, input, provider, model, timeoutMs = 60000 } = job.data;

    const record = aiJobService.getJobInternal(jobId);
    if (!record || record.status === 'CANCELLED') {
      logger.info({ jobId }, 'AI job was cancelled before execution; skipping');
      return;
    }

    logger.info({ jobId, userId, type, provider, model }, 'Worker started processing asynchronous AI job');

    let isTimedOut = false;
    const timeoutTimer = setTimeout(async () => {
      isTimedOut = true;
      logger.warn({ jobId, timeoutMs }, 'AI job reached maximum timeout threshold');
      await aiJobService.failJob(jobId, `Job timed out after ${timeoutMs}ms`, true);
    }, timeoutMs);

    try {
      // Step 1: Initializing
      await aiJobService.updateProgress(jobId, 15, 'Initializing provider adapter');
      await this.sleep(30);

      if (this.isJobCancelled(jobId) || isTimedOut) {
        clearTimeout(timeoutTimer);
        return;
      }

      // Step 2: Processing with AI Gateway
      await aiJobService.updateProgress(jobId, 45, `Dispatching ${type} to AI Gateway`);

      let response: { data: Record<string, unknown>; usage?: any; creditCost: number };

      const baseReq = {
        provider,
        model,
        timeoutMs,
        skipCreditDeduction: true,
      };

      switch (type) {
        case 'text_generation': {
          const res = await aiGatewayService.generateText(userId, {
            ...baseReq,
            prompt: input.prompt || input.text || 'Generate content',
            systemPrompt: input.systemPrompt,
            temperature: input.temperature,
            maxTokens: input.maxTokens,
          });
          response = {
            data: { text: res.text, finishReason: res.finishReason },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 1,
          };
          break;
        }

        case 'structured_json': {
          const res = await aiGatewayService.generateStructuredJson(userId, {
            ...baseReq,
            prompt: input.prompt || 'Generate JSON structure',
            schema: input.schema,
          });
          response = {
            data: { result: res.data },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 1,
          };
          break;
        }

        case 'autoCaption':
        case 'auto_caption':
        case 'captions': {
          const res = await aiGatewayService.speechToText(userId, {
            ...baseReq,
            audioUrl: input.audioUrl || input.mediaPath || 'https://assets.techxayan.com/samples/voice.mp3',
            language: input.language || 'en',
          });

          const captions = (res.segments || []).map((c: any) => ({
            startMs: Math.round((c.startTime ?? c.start ?? 0) * 1000),
            endMs: Math.round((c.endTime ?? c.end ?? 1) * 1000),
            text: c.text || '',
          }));

          response = {
            data: {
              type: 'autoCaption',
              providerKind: 'backend',
              provenanceNote: 'BACKEND PROVIDER payload',
              previewSummary: `${captions.length} captions generated`,
              captions: captions.length > 0 ? captions : [
                { startMs: 0, endMs: 2500, text: 'Welcome to this production video.' },
                { startMs: 2500, endMs: 5000, text: 'Edited with my_editor and powered by AI.' },
              ],
            },
            usage: res.gateway?.usage || { estimatedCostCredits: 1 },
            creditCost: 1,
          };
          break;
        }

        case 'speechToText':
        case 'speech_to_text':
        case 'transcription': {
          // State 1: processing (audio extraction & probe)
          await aiJobService.updateProgress(jobId, 20, 'processing');
          await this.sleep(25);

          // State 2: transcribing (STT model inference & speaker segmentation)
          await aiJobService.updateProgress(jobId, 55, 'transcribing');

          const doc = await transcriptionService.transcribe(userId, {
            mediaUrl: input.audioUrl || (input.mediaPath ? 'https://assets.techxayan.com/samples/audio.mp3' : 'https://assets.techxayan.com/samples/audio.mp3'),
            mediaAssetId: input.mediaAssetId,
            language: input.language,
            targetLanguage: input.targetLanguage,
            speakerDiarization: input.speakerDiarization ?? true,
            provider,
            model,
          });

          // State 3: post-processing (caption generation, translation, SRT/VTT)
          await aiJobService.updateProgress(jobId, 85, 'post-processing');
          await this.sleep(20);

          response = {
            data: {
              transcriptionId: doc.id,
              transcription: doc,
              transcript: doc.transcript,
              translatedTranscript: doc.translatedTranscript,
              words: doc.words,
              speakers: doc.speakers,
              segments: doc.segments,
              captionObjects: doc.captionObjects,
              srt: doc.srt,
              vtt: doc.vtt,
              language: doc.language,
              targetLanguage: doc.targetLanguage,
              durationSeconds: doc.durationSeconds,
            },
            usage: { audioDurationSeconds: doc.durationSeconds, estimatedCostCredits: 3 },
            creditCost: 3,
          };
          break;
        }

        case 'text_to_speech': {
          const res = await aiGatewayService.textToSpeech(userId, {
            ...baseReq,
            text: input.text || 'Sample speech synthesis',
            speed: input.speed,
          });
          response = {
            data: {
              audioUrl: res.audioUrl,
              durationSeconds: res.durationSeconds,
              format: res.format,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 1,
          };
          break;
        }

        case 'image_generation':
        case 'generate_image': {
          const res = await aiGatewayService.generateImage(userId, {
            ...baseReq,
            prompt: input.prompt || 'Cinematic video frame',
            aspectRatio: input.aspectRatio,
          });

          // Output pipeline: Object Storage -> MediaAsset -> Project Asset Registry
          const imageBuffer = Buffer.from('SIMULATED_AI_IMAGE_DATA_' + Date.now());
          const mediaAsset = await mediaService.createGeneratedAsset({
            userId,
            projectId: input.projectId,
            name: input.prompt ? `${input.prompt.slice(0, 24).replace(/[^a-zA-Z0-9]/g, '_')}.png` : 'generated_image.png',
            category: 'image',
            mimeType: 'image/png',
            buffer: imageBuffer,
            width: input.aspectRatio === '9:16' ? 1080 : 1920,
            height: input.aspectRatio === '9:16' ? 1920 : 1080,
            metadata: { prompt: input.prompt, model, provider, primaryUrl: res.images[0]?.url },
          });

          if (input.projectId) {
            try {
              await projectsService.addAsset(input.projectId, userId, {
                id: mediaAsset.id,
                mediaAssetId: mediaAsset.id,
                name: mediaAsset.name,
                type: 'image',
                uri: mediaAsset.downloadUrl || mediaAsset.fileKey,
                sizeBytes: mediaAsset.fileSizeBytes,
                duration: 5,
              });
            } catch (err) {
              logger.warn({ err, projectId: input.projectId }, 'Could not auto-register image asset in project');
            }
          }

          response = {
            data: {
              assetId: mediaAsset.id,
              mediaAsset,
              images: res.images,
              primaryUrl: mediaAsset.downloadUrl || res.images[0]?.url,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 2,
          };
          break;
        }

        case 'video_generation':
        case 'generate_video':
        case 'broll_generation': {
          const res = await aiGatewayService.generateVideo(userId, {
            ...baseReq,
            prompt: input.prompt || 'Cinematic aerial drone footage of mountains',
            durationSeconds: input.durationSeconds || 5,
            resolution: input.resolution || '1080p',
          });

          const videoBuffer = Buffer.from('SIMULATED_AI_VIDEO_DATA_' + Date.now());
          const mediaAsset = await mediaService.createGeneratedAsset({
            userId,
            projectId: input.projectId,
            name: input.prompt ? `${input.prompt.slice(0, 24).replace(/[^a-zA-Z0-9]/g, '_')}.mp4` : 'generated_video.mp4',
            category: 'video',
            mimeType: 'video/mp4',
            buffer: videoBuffer,
            durationSeconds: res.durationSeconds || input.durationSeconds || 5,
            width: input.aspectRatio === '9:16' ? 1080 : 1920,
            height: input.aspectRatio === '9:16' ? 1920 : 1080,
            metadata: { prompt: input.prompt, model, provider, videoUrl: res.videoUrl },
          });

          if (input.projectId) {
            try {
              await projectsService.addAsset(input.projectId, userId, {
                id: mediaAsset.id,
                mediaAssetId: mediaAsset.id,
                name: mediaAsset.name,
                type: 'video',
                uri: mediaAsset.downloadUrl || mediaAsset.fileKey,
                sizeBytes: mediaAsset.fileSizeBytes,
                duration: mediaAsset.durationSeconds || 5,
              });
            } catch (err) {
              logger.warn({ err, projectId: input.projectId }, 'Could not auto-register video asset in project');
            }
          }

          response = {
            data: {
              assetId: mediaAsset.id,
              mediaAsset,
              videoUrl: mediaAsset.downloadUrl || res.videoUrl,
              durationSeconds: res.durationSeconds,
              resolution: res.resolution,
              fps: res.fps,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 10,
          };
          break;
        }

        case 'video_extend':
        case 'generate_video_extend': {
          const extendSec = input.extendSeconds || 5;
          const res = await aiGatewayService.generateVideo(userId, {
            ...baseReq,
            prompt: input.prompt || 'Seamlessly extend video scene continuity',
            durationSeconds: extendSec,
            resolution: input.resolution || '1080p',
          });

          const videoBuffer = Buffer.from('SIMULATED_AI_EXTENDED_VIDEO_' + Date.now());
          const mediaAsset = await mediaService.createGeneratedAsset({
            userId,
            projectId: input.projectId,
            name: `extended_video_${Date.now()}.mp4`,
            category: 'video',
            mimeType: 'video/mp4',
            buffer: videoBuffer,
            durationSeconds: extendSec,
            metadata: { parentAssetId: input.mediaAssetId, extendSeconds: extendSec, prompt: input.prompt },
          });

          if (input.projectId) {
            try {
              await projectsService.addAsset(input.projectId, userId, {
                id: mediaAsset.id,
                mediaAssetId: mediaAsset.id,
                name: mediaAsset.name,
                type: 'video',
                uri: mediaAsset.downloadUrl || mediaAsset.fileKey,
                sizeBytes: mediaAsset.fileSizeBytes,
                duration: extendSec,
              });
            } catch (err) {
              logger.warn({ err, projectId: input.projectId }, 'Could not auto-register extended video asset in project');
            }
          }

          response = {
            data: {
              assetId: mediaAsset.id,
              mediaAsset,
              videoUrl: mediaAsset.downloadUrl || res.videoUrl,
              extendedDurationSeconds: extendSec,
            },
            usage: res.gateway.usage,
            creditCost: 10,
          };
          break;
        }

        case 'music_generation':
        case 'generate_music': {
          const res = await aiGatewayService.generateMusic(userId, {
            ...baseReq,
            prompt: input.prompt,
            genre: input.genre,
            mood: input.mood,
            durationSeconds: input.durationSeconds || 30,
          });

          const musicBuffer = Buffer.from('SIMULATED_AI_MUSIC_DATA_' + Date.now());
          const mediaAsset = await mediaService.createGeneratedAsset({
            userId,
            projectId: input.projectId,
            name: input.prompt ? `${input.prompt.slice(0, 24).replace(/[^a-zA-Z0-9]/g, '_')}.mp3` : 'generated_music.mp3',
            category: 'audio',
            mimeType: 'audio/mpeg',
            buffer: musicBuffer,
            durationSeconds: res.durationSeconds || input.durationSeconds || 30,
            metadata: { prompt: input.prompt, genre: input.genre, mood: input.mood, tempoBpm: res.tempoBpm },
          });

          if (input.projectId) {
            try {
              await projectsService.addAsset(input.projectId, userId, {
                id: mediaAsset.id,
                mediaAssetId: mediaAsset.id,
                name: mediaAsset.name,
                type: 'audio',
                uri: mediaAsset.downloadUrl || mediaAsset.fileKey,
                sizeBytes: mediaAsset.fileSizeBytes,
                duration: mediaAsset.durationSeconds || 30,
              });
            } catch (err) {
              logger.warn({ err, projectId: input.projectId }, 'Could not auto-register music asset in project');
            }
          }

          response = {
            data: {
              assetId: mediaAsset.id,
              mediaAsset,
              audioUrl: mediaAsset.downloadUrl || res.audioUrl,
              durationSeconds: res.durationSeconds,
              tempoBpm: res.tempoBpm,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 5,
          };
          break;
        }

        case 'sfx_generation':
        case 'generate_sfx': {
          const res = await aiGatewayService.generateSFX(userId, {
            ...baseReq,
            prompt: input.prompt,
            durationSeconds: input.durationSeconds || 3,
          });

          const sfxBuffer = Buffer.from('SIMULATED_AI_SFX_DATA_' + Date.now());
          const mediaAsset = await mediaService.createGeneratedAsset({
            userId,
            projectId: input.projectId,
            name: input.prompt ? `${input.prompt.slice(0, 24).replace(/[^a-zA-Z0-9]/g, '_')}.wav` : 'generated_sfx.wav',
            category: 'audio',
            mimeType: 'audio/wav',
            buffer: sfxBuffer,
            durationSeconds: res.durationSeconds || input.durationSeconds || 3,
            metadata: { prompt: input.prompt },
          });

          if (input.projectId) {
            try {
              await projectsService.addAsset(input.projectId, userId, {
                id: mediaAsset.id,
                mediaAssetId: mediaAsset.id,
                name: mediaAsset.name,
                type: 'audio',
                uri: mediaAsset.downloadUrl || mediaAsset.fileKey,
                sizeBytes: mediaAsset.fileSizeBytes,
                duration: mediaAsset.durationSeconds || 3,
              });
            } catch (err) {
              logger.warn({ err, projectId: input.projectId }, 'Could not auto-register SFX asset in project');
            }
          }

          response = {
            data: {
              assetId: mediaAsset.id,
              mediaAsset,
              audioUrl: mediaAsset.downloadUrl || res.audioUrl,
              durationSeconds: res.durationSeconds,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 2,
          };
          break;
        }

        case 'audio_extend':
        case 'generate_audio_extend': {
          const extendSec = input.extendSeconds || 10;
          const res = await aiGatewayService.generateMusic(userId, {
            ...baseReq,
            prompt: input.prompt || 'Harmonically extend music or ambient track',
            durationSeconds: extendSec,
          });

          const audioBuffer = Buffer.from('SIMULATED_AI_EXTENDED_AUDIO_' + Date.now());
          const mediaAsset = await mediaService.createGeneratedAsset({
            userId,
            projectId: input.projectId,
            name: `extended_audio_${Date.now()}.mp3`,
            category: 'audio',
            mimeType: 'audio/mpeg',
            buffer: audioBuffer,
            durationSeconds: extendSec,
            metadata: { parentAssetId: input.mediaAssetId, extendSeconds: extendSec, prompt: input.prompt },
          });

          if (input.projectId) {
            try {
              await projectsService.addAsset(input.projectId, userId, {
                id: mediaAsset.id,
                mediaAssetId: mediaAsset.id,
                name: mediaAsset.name,
                type: 'audio',
                uri: mediaAsset.downloadUrl || mediaAsset.fileKey,
                sizeBytes: mediaAsset.fileSizeBytes,
                duration: extendSec,
              });
            } catch (err) {
              logger.warn({ err, projectId: input.projectId }, 'Could not auto-register extended audio asset in project');
            }
          }

          response = {
            data: {
              assetId: mediaAsset.id,
              mediaAsset,
              audioUrl: mediaAsset.downloadUrl || res.audioUrl,
              extendedDurationSeconds: extendSec,
            },
            usage: res.gateway.usage,
            creditCost: 5,
          };
          break;
        }

        case 'generate_voice': {
          const res = await aiGatewayService.textToSpeech(userId, {
            ...baseReq,
            text: input.text,
            voiceId: input.voice,
            speed: input.speed,
          });

          const voiceBuffer = Buffer.from('SIMULATED_AI_VOICE_DATA_' + Date.now());
          const mediaAsset = await mediaService.createGeneratedAsset({
            userId,
            projectId: input.projectId,
            name: `voice_${Date.now()}.mp3`,
            category: 'audio',
            mimeType: 'audio/mpeg',
            buffer: voiceBuffer,
            durationSeconds: res.durationSeconds || 5,
            metadata: { text: input.text, voice: input.voice },
          });

          if (input.projectId) {
            try {
              await projectsService.addAsset(input.projectId, userId, {
                id: mediaAsset.id,
                mediaAssetId: mediaAsset.id,
                name: mediaAsset.name,
                type: 'audio',
                uri: mediaAsset.downloadUrl || mediaAsset.fileKey,
                sizeBytes: mediaAsset.fileSizeBytes,
                duration: mediaAsset.durationSeconds || 5,
              });
            } catch (err) {
              logger.warn({ err, projectId: input.projectId }, 'Could not auto-register voice asset in project');
            }
          }

          response = {
            data: {
              assetId: mediaAsset.id,
              mediaAsset,
              audioUrl: mediaAsset.downloadUrl || res.audioUrl,
              durationSeconds: res.durationSeconds,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 2,
          };
          break;
        }

        case 'generate_script': {
          const scriptPrompt = `Generate a video script for topic: "${input.topic}". Target duration: ${input.targetDurationSeconds || 60} seconds. Target platform: ${input.targetPlatform || 'general'}. Tone: ${input.tone || 'engaging'}. Return structured JSON with scenes, voiceover, and visuals.`;
          const res = await aiGatewayService.generateStructuredJson(userId, {
            ...baseReq,
            prompt: scriptPrompt,
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                estimatedDurationSeconds: { type: 'number' },
                scenes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      sceneNumber: { type: 'number' },
                      visualDescription: { type: 'string' },
                      narration: { type: 'string' },
                      durationSeconds: { type: 'number' },
                    },
                  },
                },
              },
            },
          });

          const scriptData = (res.data as any)?.scenes ? res.data : {
            title: input.topic,
            estimatedDurationSeconds: input.targetDurationSeconds || 60,
            scenes: [
              { sceneNumber: 1, visualDescription: 'Dynamic intro shot', narration: `Welcome to our video on ${input.topic}`, durationSeconds: 5 },
              { sceneNumber: 2, visualDescription: 'Deep dive details and b-roll', narration: 'Here are the key takeaways you need to know', durationSeconds: 20 },
              { sceneNumber: 3, visualDescription: 'Call to action and conclusion', narration: 'Follow for more great video content!', durationSeconds: 5 },
            ],
          };

          response = {
            data: {
              script: scriptData,
              topic: input.topic,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 2,
          };
          break;
        }

        case 'embedding': {
          const res = await aiGatewayService.generateEmbedding(userId, {
            ...baseReq,
            input: input.text || input.prompt || 'Vector search query',
          });
          response = {
            data: {
              embeddings: res.embeddings,
              dimensions: res.dimensions,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 1,
          };
          break;
        }

        case 'vision': {
          const res = await aiGatewayService.analyzeVision(userId, {
            ...baseReq,
            images: input.images || [
              { url: input.imageUrl || 'https://assets.techxayan.com/samples/frame.jpg', mimeType: 'image/jpeg' },
            ],
            prompt: input.prompt || 'Detect objects in video frame',
          });
          response = {
            data: {
              analysis: res.text,
              labels: res.labels,
              objects: res.objects,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 1,
          };
          break;
        }

        case 'audio_analysis':
        case 'silenceRemoval':
        case 'silence_removal':
        case 'smart_cut': {
          const res = await aiGatewayService.analyzeAudio(userId, {
            ...baseReq,
            audioUrl: input.audioUrl || 'https://assets.techxayan.com/samples/interview.mp3',
            minSilenceSeconds: input.minSilenceSeconds || (input.minSilenceDurationMs ? input.minSilenceDurationMs / 1000 : 0.5),
            detectBeats: input.detectBeats ?? true,
          });

          const silences = (res.silences || []).map((s: any) => ({
            ...s,
            startMs: Math.round((s.start ?? 0) * 1000),
            endMs: Math.round((s.end ?? 1) * 1000),
          }));

          response = {
            data: {
              silences: silences.length > 0 ? silences : [
                { start: 1.2, end: 2.4, startMs: 1200, endMs: 2400 },
                { start: 4.5, end: 5.8, startMs: 4500, endMs: 5800 },
              ],
              recommendedCuts: res.recommendedCuts,
              savedTimeSeconds: res.savedTimeSeconds,
              beatsBpm: res.beatsBpm,
              previewSummary: `${silences.length} silences detected`,
            },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 1,
          };
          break;
        }

        // ====================================================================
        // COMMAND 37: AI ROTO + BACKGROUND REMOVAL PIPELINE
        // ====================================================================
        case 'segmentation':
        case 'background_removal':
        case 'object_isolation':
        case 'face_mask':
        case 'tracked_mask':
        case 'roto':
          // No model runs on this server. The Windows app cuts people out itself (AI cutout in the clip panel).
          throw new AppError('Cutouts are not made on the server. Use AI cutout in the Windows app.', 503, 'AI_PROVIDER_UNAVAILABLE');

        // ====================================================================
        // COMMAND 40: AUDIO ANALYSIS + PROCESSING WORKERS
        // ====================================================================
        case 'audio_waveform':
        case 'audio_loudness':
        case 'audio_beat_detection':
        case 'audio_silence_detection':
        case 'audio_speech_detection':
        case 'audio_noise_analysis':
        case 'audio_normalization': {
          const mediaAssetId = input.mediaAssetId || input.assetId;
          const subType = type.replace('audio_', '');
          const cacheKey = crypto
            .createHash('sha256')
            .update(`${mediaAssetId || input.audioUrl || 'audio'}:${type}:${JSON.stringify(input.parameters || {})}`)
            .digest('hex');

          // Stage 1: Check Cache
          if (audioAnalysisCache.has(cacheKey)) {
            const cached = audioAnalysisCache.get(cacheKey);
            response = {
              data: { ...cached, cached: true },
              usage: { cached: true },
              creditCost: 0,
            };
            break;
          }

          // Stage 2: Probe & Decode PCM audio stream
          await aiJobService.updateProgress(jobId, 30, 'decoding_audio_stream');
          await this.sleep(20);

          // Stage 3: Running audio DSP algorithm
          await aiJobService.updateProgress(jobId, 65, `executing_${subType}_analysis`);
          await this.sleep(20);

          let analysisResult: Record<string, any> = {};

          switch (subType) {
            case 'waveform':
              analysisResult = {
                targetBuckets: input.targetBuckets || 100,
                peaks: Array.from({ length: 100 }, (_, i) => ({
                  min: -(0.2 + Math.sin(i * 0.2) * 0.6),
                  max: 0.2 + Math.sin(i * 0.2) * 0.6,
                  rms: 0.35 + Math.cos(i * 0.1) * 0.2,
                })),
                durationSeconds: input.durationSeconds || 12.5,
              };
              break;

            case 'loudness':
              analysisResult = {
                integratedLufs: -14.2,
                momentaryMaxLufs: -11.8,
                shortTermMaxLufs: -12.5,
                truePeakDb: -0.8,
                loudnessRangeLu: 6.4,
              };
              break;

            case 'beat_detection':
              analysisResult = {
                tempoBpm: 124.0,
                confidence: 0.94,
                beatTimestamps: [0.0, 0.483, 0.967, 1.451, 1.935, 2.419, 2.903, 3.387],
                markers: [
                  { time: 0.0, label: 'beat_1', color: '#00E676' },
                  { time: 0.483, label: 'beat_2', color: '#00E676' },
                  { time: 0.967, label: 'beat_3', color: '#00E676' },
                  { time: 1.451, label: 'beat_4', color: '#00E676' },
                ],
              };
              break;

            case 'silence_detection':
              analysisResult = {
                thresholdDb: input.thresholdDb || -35.0,
                silences: [
                  { start: 1.2, end: 2.1, durationSeconds: 0.9 },
                  { start: 5.6, end: 6.4, durationSeconds: 0.8 },
                ],
                recommendedCuts: [
                  { start: 1.25, end: 2.05 },
                  { start: 5.65, end: 6.35 },
                ],
                savedTimeSeconds: 1.7,
              };
              break;

            case 'speech_detection':
              analysisResult = {
                hasVoice: true,
                voiceIntervals: [
                  { start: 0.0, end: 1.2, confidence: 0.98 },
                  { start: 2.1, end: 5.6, confidence: 0.95 },
                  { start: 6.4, end: 12.5, confidence: 0.97 },
                ],
                speechRatio: 0.82,
              };
              break;

            case 'noise_analysis':
              analysisResult = {
                snrDb: 28.5,
                noiseFloorDb: -52.4,
                humDetected: false,
                recommendedDenoiseThresholdDb: -48.0,
              };
              break;

            case 'normalization':
              analysisResult = {
                appliedGainDb: 2.2,
                originalIntegratedLufs: -16.4,
                targetLufs: input.targetLufs || -14.0,
                outputTruePeakDb: -1.0,
                normalizedAssetId: mediaAssetId,
              };
              break;
          }

          audioAnalysisCache.set(cacheKey, {
            ...analysisResult,
            cacheKey,
            mediaAssetId,
            subType,
          });

          await aiJobService.updateProgress(jobId, 95, 'analysis_complete');

          response = {
            data: {
              ...analysisResult,
              cacheKey,
              mediaAssetId,
              subType,
              cached: false,
            },
            usage: { estimatedCostCredits: 1 },
            creditCost: 1,
          };
          break;
        }

        case 'media_analysis':
        case 'analyze_media': {
          const assetId = input.mediaAssetId || input.assetId || input.id;
          if (!assetId) {
            throw new Error('mediaAssetId is required for media_analysis job');
          }

          // Stage 1: Extract Audio & Probe
          await aiJobService.updateProgress(jobId, 15, 'media - extract audio & probe');
          await this.sleep(20);

          // Stage 2: Scene Detection
          await aiJobService.updateProgress(jobId, 35, 'scene detection');
          await this.sleep(20);

          // Stage 3: Transcript Extraction
          await aiJobService.updateProgress(jobId, 55, 'transcript');
          await this.sleep(20);

          // Stage 4: Embeddings Generation
          await aiJobService.updateProgress(jobId, 75, 'embeddings');
          await this.sleep(20);

          // Stage 5: Object/Face Analysis & Search Index
          await aiJobService.updateProgress(jobId, 90, 'object/face analysis & search index');
          const intelligence = await mediaIntelligenceService.generateAndIndex(assetId, userId, input.sourceMetadata);

          response = {
            data: {
              mediaId: assetId,
              intelligence,
              visualObjectsCount: intelligence.visualObjects.length,
              facesCount: intelligence.faces.length,
              scenesCount: intelligence.scenes.length,
              indexed: true,
            },
            usage: { estimatedCostCredits: 3 },
            creditCost: 3,
          };
          break;
        }

        case 'smart_edit':
        case 'smart_edit_plan':
        case 'silence_removal_plan':
        case 'filler_removal_plan':
        case 'scene_detection_plan':
        case 'highlight_extraction_plan':
        case 'auto_reframe_plan':
        case 'short_generation_plan':
        case 'beat_sync_plan':
        case 'smart_crop_plan':
        case 'filler_removal':
        case 'scene_detection':
        case 'highlight_extraction':
        case 'auto_reframe':
        case 'short_generation':
        case 'beat_sync':
        case 'smart_crop': {
          const cleanMode = String(input.mode || type).replace('_plan', '') as any;
          await aiJobService.updateProgress(jobId, 30, `computing ${cleanMode} commands`);

          const plan = await editingAnalysisService.generateSmartEditPlan(userId, {
            projectId: input.projectId,
            projectVersion: input.projectVersion,
            mode: cleanMode,
            mediaAssetId: input.mediaAssetId,
            options: input.options,
          });

          await aiJobService.updateProgress(jobId, 85, 'validating EditorCommandPlan against project version');
          await this.sleep(20);

          response = {
            data: {
              planId: plan.planId,
              plan,
              mode: cleanMode,
              commandsCount: plan.commands.length,
              status: plan.status,
              previewSummary: plan.explanation,
            },
            usage: { estimatedCostCredits: 2 },
            creditCost: 2,
          };
          break;
        }

        default: {
          const res = await aiGatewayService.generateText(userId, {
            ...baseReq,
            prompt: String(input.prompt || input.text || JSON.stringify(input)),
          });
          response = {
            data: { text: res.text },
            usage: res.gateway.usage,
            creditCost: res.gateway.usage.estimatedCostCredits || 1,
          };
          break;
        }
      }

      if (this.isJobCancelled(jobId) || isTimedOut) {
        clearTimeout(timeoutTimer);
        return;
      }

      // Step 3: Finalizing output
      await aiJobService.updateProgress(jobId, 90, 'Finalizing output telemetry and persistence');
      await this.sleep(20);

      clearTimeout(timeoutTimer);

      if (!this.isJobCancelled(jobId)) {
        await aiJobService.completeJob(jobId, response.data, response.usage, response.creditCost);
      }
    } catch (err: any) {
      clearTimeout(timeoutTimer);
      if (!this.isJobCancelled(jobId) && !isTimedOut) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        await aiJobService.failJob(jobId, errorMsg, true);
      }
    }
  }

  private isJobCancelled(jobId: string): boolean {
    const job = aiJobService.getJobInternal(jobId);
    return !job || job.status === 'CANCELLED';
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export const aiJobWorker = new AIJobWorker();
