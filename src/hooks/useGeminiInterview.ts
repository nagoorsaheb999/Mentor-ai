'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { buildInterviewPrompt } from '@/ai/prompts/master';

export type GeminiInterviewStatus =
  | 'idle'
  | 'connecting'
  | 'ai-speaking'
  | 'listening'
  | 'thinking'
  | 'paused'
  | 'ended';

export interface LiveTranscriptEntry {
  role: 'assistant' | 'user';
  transcript: string;
  text: string;
  transcriptType: 'partial' | 'final';
  timestamp: number;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface UseGeminiInterviewOptions {
  sessionId: string;
  getToken: () => string | null;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onsoundstart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function getPreferredEnglishLocale(): string {
  if (typeof window === 'undefined') return 'en-US';
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.includes('Kolkata') || tz.includes('Calcutta')) {
      return 'en-IN';
    }
  } catch {
    // Ignore
  }
  if (typeof navigator !== 'undefined' && navigator.language?.startsWith('en-')) {
    return navigator.language;
  }
  return 'en-US';
}

function encodeWav16k(chunks: Float32Array[], inputSampleRate: number): Blob {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const targetRate = 16000;
  const ratio = inputSampleRate / targetRate;
  const outputLength = Math.max(1, Math.floor(merged.length / ratio));
  const buffer = new ArrayBuffer(44 + outputLength * 2);
  const view = new DataView(buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + outputLength * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, outputLength * 2, true);

  let writePos = 44;
  for (let i = 0; i < outputLength; i++) {
    const srcIdx = Math.min(merged.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, merged[srcIdx]));
    view.setInt16(writePos, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    writePos += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function cleanLiveText(text: string): string {
  return text
    .replace(/\b(uh+|um+|ah+|er+)\b[,.]?/gi, ' ')
    .replace(/\b(\w+\s+\w+)(?:\s+\1\b)+/gi, '$1')
    .replace(/\b(\w+)(?:\s+\1\b)+/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripWelcomeBackPrefix(text: string): string {
  return text.replace(/^\s*welcome\s+back[^!.?]*[!.?]\s*/i, '').trim() || text.trim();
}

function isUserGoodbye(text: string): boolean {
  const clean = text.trim().toLowerCase();
  return /\b(bye|goodbye|good bye|see you|take care|end (?:the |this )?(?:interview|call|session)|that'?s all|wrap up|we(?:'re| are) done|i(?:'m| am) done)\b/i.test(
    clean
  );
}

function selectLockedMaleVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = englishVoices.length ? englishVoices : voices;

  const malePreferred = [
    'Microsoft David',
    'Microsoft Mark',
    'Microsoft Guy',
    'Microsoft Andrew',
    'Microsoft Brian',
    'Microsoft Ryan',
    'Microsoft Christopher',
    'Microsoft George',
    'Google UK English Male',
    'Daniel',
    'Alex',
    'Aaron',
    'Arthur',
    'Fred',
    'Male',
  ];

  for (const name of malePreferred) {
    const match = pool.find((v) => v.name.toLowerCase().includes(name.toLowerCase()));
    if (match) return match;
  }

  const femaleNames = [
    'zira', 'hazel', 'susan', 'jenny', 'aria', 'sara', 'michelle',
    'sonia', 'libby', 'samantha', 'victoria', 'karen', 'moira',
    'tessa', 'fiona', 'female', 'google us english', 'google uk english female',
  ];
  const nonFemale = pool.find(
    (v) => !femaleNames.some((f) => v.name.toLowerCase().includes(f))
  );
  return nonFemale || pool[0];
}

export function useGeminiInterview({ sessionId, getToken }: UseGeminiInterviewOptions) {
  const [isCallActive, setIsCallActive] = useState(false);
  const [status, setStatus] = useState<GeminiInterviewStatus>('idle');
  const [transcript, setTranscript] = useState<LiveTranscriptEntry[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const isCallActiveRef = useRef(false);
  const isPausedRef = useRef(false);
  const isMutedRef = useRef(false);
  const statusRef = useRef<GeminiInterviewStatus>('idle');
  const systemPromptRef = useRef('');
  const messagesRef = useRef<ChatMessage[]>([]);
  const lockedVoiceRef = useRef<SpeechSynthesisVoice | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const pcmSampleRateRef = useRef(48000);
  const pcmProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const isPcmRecordingRef = useRef(false);

  const silenceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const noSpeechNudgeTimerRef = useRef<NodeJS.Timeout | null>(null);
  const listenDelayTimerRef = useRef<NodeJS.Timeout | null>(null);
  const liveTranscribeTimerRef = useRef<NodeJS.Timeout | null>(null);
  const userWordRevealTimerRef = useRef<NodeJS.Timeout | null>(null);
  const userTargetTextRef = useRef('');
  const userDisplayedWordCountRef = useRef(0);
  const lastLiveChunkCountRef = useRef(0);
  const isLiveTranscribingRef = useRef(false);
  const latestLiveTranscriptRef = useRef('');
  const turnIdRef = useRef(0);
  const voiceDetectedAtRef = useRef<number | null>(null);
  const committedUserTextRef = useRef('');
  const sessionFinalRef = useRef('');
  const sessionInterimRef = useRef('');
  const isProcessingTurnRef = useRef(false);
  const hasSpokenInTurnRef = useRef(false);
  const pendingEndAfterReplyRef = useRef(false);
  const speechRecUnsupportedRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Sentence speech queue & live word-by-word reveal state
  const speechQueueRef = useRef<string[]>([]);
  const isSpeakingQueueRef = useRef(false);
  const speechDoneResolversRef = useRef<Array<() => void>>([]);
  const spokenPrefixRef = useRef('');

  // Lock in a single consistent male voice as soon as voices are available
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const resolveVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0 && !lockedVoiceRef.current) {
        lockedVoiceRef.current = selectLockedMaleVoice(voices);
      }
    };
    resolveVoice();
    window.speechSynthesis.addEventListener('voiceschanged', resolveVoice);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', resolveVoice);
    };
  }, []);

  const updateStatus = useCallback((next: GeminiInterviewStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const persistTranscriptEntry = useCallback(
    async (role: 'ai' | 'candidate', content: string) => {
      const token = getToken();
      if (!token || !sessionId || !content.trim()) return;
      try {
        await fetch('/api/interview/transcript', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            sessionId,
            entry: {
              role,
              content: content.trim(),
              timestamp: Date.now(),
            },
          }),
        });
      } catch {
        // Non-blocking background persistence
      }
    },
    [getToken, sessionId]
  );

  const applyLiveTranscript = useCallback(
    (role: 'assistant' | 'user', clean: string, transcriptType: 'partial' | 'final') => {
      if (!clean) return;

      setTranscript((prev) => {
        const next = [...prev];
        const lastIdx = next.length - 1;
        const last = lastIdx >= 0 ? next[lastIdx] : null;

        if (last && last.role === role && last.transcriptType === 'partial') {
          next[lastIdx] = {
            ...last,
            transcript: clean,
            text: clean,
            transcriptType,
            timestamp: Date.now(),
          };
          return next;
        }

        if (
          last &&
          last.role === role &&
          last.transcriptType === 'final' &&
          transcriptType === 'final' &&
          last.transcript === clean
        ) {
          return prev;
        }

        next.push({
          role,
          transcript: clean,
          text: clean,
          transcriptType,
          timestamp: Date.now(),
        });
        return next;
      });
    },
    []
  );

  const upsertLiveTranscript = useCallback(
    (role: 'assistant' | 'user', text: string, transcriptType: 'partial' | 'final') => {
      const clean = role === 'user' ? cleanLiveText(text) : text.trim();
      if (!clean) return;

      if (role === 'assistant' || transcriptType === 'final') {
        if (role === 'user') {
          if (userWordRevealTimerRef.current) {
            clearInterval(userWordRevealTimerRef.current);
            userWordRevealTimerRef.current = null;
          }
          userTargetTextRef.current = '';
          userDisplayedWordCountRef.current = 0;
        }
        applyLiveTranscript(role, clean, transcriptType);
        return;
      }

      // Smooth word-by-word reveal for live user transcript (mirrors Alex's word-by-word flow)
      userTargetTextRef.current = clean;
      const targetWords = clean.split(/\s+/).filter(Boolean);
      if (userDisplayedWordCountRef.current > targetWords.length) {
        userDisplayedWordCountRef.current = targetWords.length;
      }

      if (targetWords.length <= userDisplayedWordCountRef.current + 1) {
        userDisplayedWordCountRef.current = targetWords.length;
        applyLiveTranscript('user', clean, 'partial');
        return;
      }

      if (!userWordRevealTimerRef.current) {
        userWordRevealTimerRef.current = setInterval(() => {
          const words = userTargetTextRef.current.split(/\s+/).filter(Boolean);
          if (userDisplayedWordCountRef.current >= words.length) {
            if (userWordRevealTimerRef.current) {
              clearInterval(userWordRevealTimerRef.current);
              userWordRevealTimerRef.current = null;
            }
            return;
          }
          userDisplayedWordCountRef.current += 1;
          const revealed = words.slice(0, userDisplayedWordCountRef.current).join(' ');
          applyLiveTranscript('user', revealed, 'partial');
        }, 55);
      }
    },
    [applyLiveTranscript]
  );

  const stopAudioPlayback = useCallback(() => {
    speechQueueRef.current = [];
    isSpeakingQueueRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    const resolvers = speechDoneResolversRef.current.splice(0);
    resolvers.forEach((r) => r());
  }, []);

  const stopListening = useCallback(() => {
    turnIdRef.current += 1;
    if (listenDelayTimerRef.current) {
      clearTimeout(listenDelayTimerRef.current);
      listenDelayTimerRef.current = null;
    }
    if (liveTranscribeTimerRef.current) {
      clearInterval(liveTranscribeTimerRef.current);
      liveTranscribeTimerRef.current = null;
    }
    if (userWordRevealTimerRef.current) {
      clearInterval(userWordRevealTimerRef.current);
      userWordRevealTimerRef.current = null;
    }
    userTargetTextRef.current = '';
    userDisplayedWordCountRef.current = 0;
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (noSpeechNudgeTimerRef.current) {
      clearTimeout(noSpeechNudgeTimerRef.current);
      noSpeechNudgeTimerRef.current = null;
    }
    voiceDetectedAtRef.current = null;
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null;
      recognitionRef.current.onend = null;
      recognitionRef.current.onerror = null;
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    mediaRecorderRef.current = null;
    isPcmRecordingRef.current = false;
  }, []);

  const cleanupAll = useCallback(() => {
    isCallActiveRef.current = false;
    isPausedRef.current = false;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    stopListening();
    stopAudioPlayback();
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (pcmProcessorRef.current) {
      try {
        pcmProcessorRef.current.disconnect();
      } catch {
        // Ignore
      }
      pcmProcessorRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setMicLevel(0);
  }, [stopAudioPlayback, stopListening]);

  // Speaks one sentence with locked male voice & reveals words live as Alex speaks
  const speakSentenceLive = useCallback(
    (sentence: string): Promise<void> => {
      return new Promise((resolve) => {
        const cleanSentence = sentence.trim();
        if (typeof window === 'undefined' || !('speechSynthesis' in window) || !cleanSentence) {
          resolve();
          return;
        }

        if (!lockedVoiceRef.current) {
          const voices = window.speechSynthesis.getVoices();
          if (voices.length > 0) {
            lockedVoiceRef.current = selectLockedMaleVoice(voices);
          }
        }

        const utterance = new SpeechSynthesisUtterance(cleanSentence);
        if (lockedVoiceRef.current) {
          utterance.voice = lockedVoiceRef.current;
          utterance.lang = lockedVoiceRef.current.lang || 'en-US';
        } else {
          utterance.lang = 'en-US';
        }
        // Fixed consistent modulation across the entire interview
        utterance.rate = 0.98;
        utterance.pitch = 0.9;
        utterance.volume = 1.0;

        let settled = false;
        let boundaryFired = false;
        let fallbackWordTimer: NodeJS.Timeout | null = null;
        const words = cleanSentence.split(/\s+/);
        let wordIdx = 0;

        const clearFallbackTimer = () => {
          if (fallbackWordTimer) {
            clearInterval(fallbackWordTimer);
            fallbackWordTimer = null;
          }
        };

        const finishSentence = () => {
          if (settled) return;
          settled = true;
          clearFallbackTimer();
          const updatedPrefix = `${spokenPrefixRef.current} ${cleanSentence}`.trim();
          spokenPrefixRef.current = updatedPrefix;
          upsertLiveTranscript('assistant', updatedPrefix, 'partial');
          resolve();
        };

        utterance.onstart = () => {
          if (!isCallActiveRef.current || isPausedRef.current) return;
          updateStatus('ai-speaking');

          // Fallback progressive word reveal in case browser voice doesn't emit onboundary
          fallbackWordTimer = setInterval(() => {
            if (boundaryFired || settled || !isCallActiveRef.current) {
              clearFallbackTimer();
              return;
            }
            if (wordIdx < words.length) {
              wordIdx += 1;
              const partial = `${spokenPrefixRef.current} ${words.slice(0, wordIdx).join(' ')}`.trim();
              upsertLiveTranscript('assistant', partial, 'partial');
            }
          }, 260);
        };

        utterance.onboundary = (ev: SpeechSynthesisEvent) => {
          if (ev.name === 'word' && !settled && isCallActiveRef.current) {
            boundaryFired = true;
            clearFallbackTimer();
            const endIdx = ev.charIndex + (ev.charLength || 0);
            const revealed = cleanSentence.slice(0, Math.max(endIdx, ev.charIndex + 1)).trim();
            if (revealed) {
              const liveText = `${spokenPrefixRef.current} ${revealed}`.trim();
              upsertLiveTranscript('assistant', liveText, 'partial');
            }
          }
        };

        utterance.onend = finishSentence;
        utterance.onerror = finishSentence;

        // Safety timeout in case speechSynthesis stalls
        setTimeout(finishSentence, Math.max(5000, cleanSentence.length * 130));

        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          finishSentence();
        }
      });
    },
    [updateStatus, upsertLiveTranscript]
  );

  const drainSpeechQueue = useCallback(async () => {
    if (isSpeakingQueueRef.current) return;
    isSpeakingQueueRef.current = true;

    while (
      speechQueueRef.current.length > 0 &&
      isCallActiveRef.current &&
      !isPausedRef.current
    ) {
      const sentence = speechQueueRef.current.shift()!;
      if (!sentence.trim()) continue;
      await speakSentenceLive(sentence);
    }

    isSpeakingQueueRef.current = false;
    const resolvers = speechDoneResolversRef.current.splice(0);
    resolvers.forEach((r) => r());
  }, [speakSentenceLive]);

  const enqueueSpeech = useCallback(
    (sentence: string) => {
      const clean = sentence.trim();
      if (!clean || !isCallActiveRef.current || isPausedRef.current) return;
      speechQueueRef.current.push(clean);
      void drainSpeechQueue();
    },
    [drainSpeechQueue]
  );

  const waitForSpeechQueueIdle = useCallback((): Promise<void> => {
    if (!isSpeakingQueueRef.current && speechQueueRef.current.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      speechDoneResolversRef.current.push(resolve);
    });
  }, []);

  const startListeningRef = useRef<() => void>(() => {});
  const requestAIReplyRef = useRef<
    (userMessage?: string, options?: { hideFromTranscript?: boolean }) => Promise<void>
  >(async () => {});

  const requestAIReply = useCallback(
    async (userMessage?: string, options?: { hideFromTranscript?: boolean }) => {
      if (!isCallActiveRef.current || isProcessingTurnRef.current || isPausedRef.current) {
        return;
      }
      isProcessingTurnRef.current = true;
      stopListening();
      updateStatus('thinking');
      spokenPrefixRef.current = '';

      const token = getToken();
      if (!token) {
        setError('Authentication token missing. Please log in again.');
        isProcessingTurnRef.current = false;
        return;
      }

      const isHiddenTurn = Boolean(options?.hideFromTranscript);
      const turnMsgIndex = messagesRef.current.length;
      if (userMessage && userMessage.trim()) {
        const cleanUser = userMessage.trim();
        if (isUserGoodbye(cleanUser)) {
          pendingEndAfterReplyRef.current = true;
        }
        messagesRef.current.push({ role: 'user', content: cleanUser });
        if (!isHiddenTurn) {
          upsertLiveTranscript('user', cleanUser, 'final');
          void persistTranscriptEntry('candidate', cleanUser);
        }
      }

      abortControllerRef.current = new AbortController();
      let fullReply = '';
      let sentenceBuffer = '';

      try {
        const res = await fetch('/api/gemini/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            systemPrompt: systemPromptRef.current,
            messages: messagesRef.current,
          }),
          signal: abortControllerRef.current.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`Gemini chat failed (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload);
              if (parsed.delta) {
                fullReply += parsed.delta;
                sentenceBuffer += parsed.delta;

                // Queue each complete sentence immediately for speech + synced live transcript
                const match = sentenceBuffer.match(/^([\s\S]*?[.!?])(\s+|$)([\s\S]*)$/);
                if (match && match[1].trim().length >= 6) {
                  enqueueSpeech(match[1]);
                  sentenceBuffer = match[3] || '';
                }
              }
            } catch {
              // Ignore partial SSE line
            }
          }
        }

        const finalReply = fullReply.trim();
        if (finalReply && isCallActiveRef.current && !isPausedRef.current) {
          if (sentenceBuffer.trim()) {
            enqueueSpeech(sentenceBuffer.trim());
          }

          await waitForSpeechQueueIdle();

          if (!isCallActiveRef.current || isPausedRef.current) return;

          // Finalize Alex's transcript entry after he finishes speaking
          upsertLiveTranscript('assistant', finalReply, 'final');
          if (isHiddenTurn && messagesRef.current[turnMsgIndex]) {
            // Replace internal resume/nudge instruction with neutral context so Alex won't repeat "Welcome back" on later turns
            messagesRef.current[turnMsgIndex] = {
              role: 'user',
              content: '(Candidate is ready to continue.)',
            };
          }
          messagesRef.current.push({
            role: 'assistant',
            content: stripWelcomeBackPrefix(finalReply),
          });
          void persistTranscriptEntry('ai', finalReply);

          const lower = finalReply.toLowerCase();
          const isClosing =
            pendingEndAfterReplyRef.current ||
            lower.includes("we've covered everything") ||
            lower.includes('covered everything i wanted to discuss') ||
            lower.includes('wish you all the best');

          if (isClosing && isCallActiveRef.current) {
            pendingEndAfterReplyRef.current = false;
            isProcessingTurnRef.current = false;
            cleanupAll();
            updateStatus('ended');
            setIsCallActive(false);
            return;
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.error('Gemini turn error:', err);
          setError('Connection hiccup with Gemini. Please try speaking again.');
        }
      } finally {
        isProcessingTurnRef.current = false;
        if (isCallActiveRef.current && !isPausedRef.current) {
          // 450ms echo-guard delay before opening mic after Alex finishes speaking
          listenDelayTimerRef.current = setTimeout(() => {
            if (isCallActiveRef.current && !isPausedRef.current) {
              startListeningRef.current();
            }
          }, 450);
        }
      }
    },
    [
      cleanupAll,
      enqueueSpeech,
      getToken,
      persistTranscriptEntry,
      stopListening,
      updateStatus,
      upsertLiveTranscript,
      waitForSpeechQueueIdle,
    ]
  );

  useEffect(() => {
    requestAIReplyRef.current = requestAIReply;
  }, [requestAIReply]);

  const commitPcmTurn = useCallback(async () => {
    const myTurnId = turnIdRef.current;
    isPcmRecordingRef.current = false;
    if (liveTranscribeTimerRef.current) {
      clearInterval(liveTranscribeTimerRef.current);
      liveTranscribeTimerRef.current = null;
    }

    const hasSignificantNewAudio =
      pcmChunksRef.current.length - lastLiveChunkCountRef.current > 2;
    if (!hasSignificantNewAudio && latestLiveTranscriptRef.current) {
      void requestAIReply(latestLiveTranscriptRef.current);
      return;
    }

    if (pcmChunksRef.current.length === 0) {
      if (latestLiveTranscriptRef.current) {
        void requestAIReply(latestLiveTranscriptRef.current);
      } else if (isCallActiveRef.current && !isPausedRef.current) {
        startListeningRef.current();
      }
      return;
    }

    const wavBlob = encodeWav16k(pcmChunksRef.current, pcmSampleRateRef.current);
    const token = getToken();
    if (!token) return;

    try {
      updateStatus('thinking');
      const formData = new FormData();
      formData.append('audio', wavBlob, 'speech.wav');
      const lastAiMsg = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
      if (lastAiMsg?.content) {
        formData.append('context', lastAiMsg.content);
      }
      const res = await fetch('/api/gemini/transcribe', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (myTurnId !== turnIdRef.current) return;
      if (res.ok) {
        const data = await res.json();
        const finalText = (data.text && data.text.trim()) || latestLiveTranscriptRef.current;
        if (finalText) {
          void requestAIReply(finalText);
          return;
        }
      }
    } catch (err) {
      console.error('Final WAV transcription failed:', err);
      if (latestLiveTranscriptRef.current) {
        void requestAIReply(latestLiveTranscriptRef.current);
        return;
      }
    }

    if (isCallActiveRef.current && !isPausedRef.current) {
      startListeningRef.current();
    }
  }, [getToken, requestAIReply, updateStatus]);

  const commitUserSpeech = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }

    // If using live PCM WAV fallback, transcribe & submit immediately
    if (!recognitionRef.current && isPcmRecordingRef.current) {
      void commitPcmTurn();
      return;
    }

    const combined = [
      committedUserTextRef.current,
      sessionFinalRef.current,
      sessionInterimRef.current,
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    committedUserTextRef.current = '';
    sessionFinalRef.current = '';
    sessionInterimRef.current = '';
    hasSpokenInTurnRef.current = false;

    if (combined) {
      void requestAIReply(combined);
    }
  }, [requestAIReply]);

  const startFallbackRecorder = useCallback(async () => {
    if (!isCallActiveRef.current || isPausedRef.current) return;

    if (!streamRef.current && typeof navigator !== 'undefined' && navigator.mediaDevices) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;
      } catch (err) {
        console.error('Fallback mic access failed:', err);
        setError('Microphone access is required for the live voice interview.');
        return;
      }
    }

    const stream = streamRef.current;
    if (!stream || !isCallActiveRef.current || isPausedRef.current) return;

    if (liveTranscribeTimerRef.current) {
      clearInterval(liveTranscribeTimerRef.current);
      liveTranscribeTimerRef.current = null;
    }
    if (userWordRevealTimerRef.current) {
      clearInterval(userWordRevealTimerRef.current);
      userWordRevealTimerRef.current = null;
    }
    userTargetTextRef.current = '';
    userDisplayedWordCountRef.current = 0;

    pcmChunksRef.current = [];
    audioChunksRef.current = [];
    lastLiveChunkCountRef.current = 0;
    isLiveTranscribingRef.current = false;
    latestLiveTranscriptRef.current = '';
    hasSpokenInTurnRef.current = false;
    isPcmRecordingRef.current = true;

    const myTurnId = turnIdRef.current;

    // Fast 800ms live WAV transcription loop (valid finalized WAV every time, so words stream live!)
    liveTranscribeTimerRef.current = setInterval(async () => {
      if (
        myTurnId !== turnIdRef.current ||
        !isCallActiveRef.current ||
        isPausedRef.current ||
        statusRef.current !== 'listening' ||
        isProcessingTurnRef.current ||
        isLiveTranscribingRef.current ||
        !hasSpokenInTurnRef.current ||
        pcmChunksRef.current.length <= lastLiveChunkCountRef.current
      ) {
        return;
      }

      const token = getToken();
      if (!token) return;

      isLiveTranscribingRef.current = true;
      lastLiveChunkCountRef.current = pcmChunksRef.current.length;

      try {
        const partialWav = encodeWav16k(pcmChunksRef.current, pcmSampleRateRef.current);
        if (partialWav.size < 4000) return;

        const formData = new FormData();
        formData.append('audio', partialWav, 'live.wav');
        const lastAiMsg = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
        if (lastAiMsg?.content) {
          formData.append('context', lastAiMsg.content);
        }
        const res = await fetch('/api/gemini/transcribe', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (myTurnId !== turnIdRef.current) return;
        if (res.status === 404 || res.status === 401) {
          if (liveTranscribeTimerRef.current) {
            clearInterval(liveTranscribeTimerRef.current);
            liveTranscribeTimerRef.current = null;
          }
          return;
        }
        if (res.ok && statusRef.current === 'listening' && !isProcessingTurnRef.current) {
          const data = await res.json();
          if (myTurnId !== turnIdRef.current) return;
          if (data.text && data.text.trim()) {
            const clean = data.text.trim();
            latestLiveTranscriptRef.current = clean;
            upsertLiveTranscript('user', clean, 'partial');
          }
        }
      } catch {
        // Ignore transient live chunk errors
      } finally {
        isLiveTranscribingRef.current = false;
      }
    }, 800);
  }, [getToken, upsertLiveTranscript]);

  const startListening = useCallback(() => {
    if (!isCallActiveRef.current || isProcessingTurnRef.current || isPausedRef.current) {
      return;
    }
    stopListening();
    updateStatus('listening');

    committedUserTextRef.current = '';
    sessionFinalRef.current = '';
    sessionInterimRef.current = '';
    hasSpokenInTurnRef.current = false;

    const SpeechRec = speechRecUnsupportedRef.current ? null : getSpeechRecognitionCtor();
    if (!SpeechRec) {
      void startFallbackRecorder();
    }

    // If the user remains completely silent for 10s, Alex politely encourages them to answer
    if (noSpeechNudgeTimerRef.current) {
      clearTimeout(noSpeechNudgeTimerRef.current);
    }
    noSpeechNudgeTimerRef.current = setTimeout(() => {
      if (
        isCallActiveRef.current &&
        !isPausedRef.current &&
        statusRef.current === 'listening' &&
        !isProcessingTurnRef.current &&
        !hasSpokenInTurnRef.current &&
        !isMutedRef.current
      ) {
        void requestAIReplyRef.current(
          'The candidate has been silent for a moment. Gently and politely check in in 1 short, warm sentence—for example inviting them to share their answer when ready or ask for a hint.',
          { hideFromTranscript: true }
        );
      }
    }, 10000);

    if (!SpeechRec) {
      return;
    }

    const recognition = new SpeechRec();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = getPreferredEnglishLocale();
    recognitionRef.current = recognition;

    recognition.onsoundstart = () => {
      if (!isMutedRef.current && statusRef.current === 'listening') {
        setMicLevel(45);
      }
    };

    recognition.onspeechstart = () => {
      if (!isMutedRef.current && statusRef.current === 'listening') {
        setMicLevel(75);
      }
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (isMutedRef.current || statusRef.current !== 'listening') return;
      setMicLevel(70);

      // Rebuild current session final + interim cleanly from event.results to avoid duplicates/drops
      let finals = '';
      let interims = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = (result[0]?.transcript || '').trim();
        if (!piece) continue;
        if (result.isFinal) {
          finals = `${finals} ${piece}`.trim();
        } else {
          interims = `${interims} ${piece}`.trim();
        }
      }
      sessionFinalRef.current = finals;
      sessionInterimRef.current = interims;

      const liveText = [committedUserTextRef.current, finals, interims]
        .filter(Boolean)
        .join(' ')
        .trim();

      if (liveText) {
        hasSpokenInTurnRef.current = true;
        if (noSpeechNudgeTimerRef.current) {
          clearTimeout(noSpeechNudgeTimerRef.current);
          noSpeechNudgeTimerRef.current = null;
        }
        upsertLiveTranscript('user', liveText, 'partial');

        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = setTimeout(() => {
          commitUserSpeech();
        }, 5000);
      }
    };

    recognition.onerror = (ev) => {
      if (ev.error === 'no-speech' || ev.error === 'aborted') return;
      console.warn('SpeechRecognition warning:', ev.error);
      if (ev.error === 'not-allowed') {
        setError('Microphone permission denied. Please allow microphone access.');
        return;
      }
      // Fall back to MediaRecorder + Gemini transcription if browser SpeechRecognition fails
      if (
        ev.error === 'network' ||
        ev.error === 'service-not-allowed' ||
        ev.error === 'audio-capture' ||
        ev.error === 'language-not-supported'
      ) {
        speechRecUnsupportedRef.current = true;
        recognition.onresult = null;
        recognition.onend = null;
        recognition.onerror = null;
        recognitionRef.current = null;
        try {
          recognition.abort();
        } catch {
          // Ignore
        }
        void startFallbackRecorder();
      }
    };

    recognition.onend = () => {
      setMicLevel(0);
      // Preserve everything recognized in this session before restarting
      const carried = [sessionFinalRef.current, sessionInterimRef.current]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (carried) {
        committedUserTextRef.current = `${committedUserTextRef.current} ${carried}`.trim();
      }
      sessionFinalRef.current = '';
      sessionInterimRef.current = '';

      if (
        !speechRecUnsupportedRef.current &&
        isCallActiveRef.current &&
        statusRef.current === 'listening' &&
        !isProcessingTurnRef.current
      ) {
        setTimeout(() => {
          if (
            !speechRecUnsupportedRef.current &&
            isCallActiveRef.current &&
            statusRef.current === 'listening' &&
            !isProcessingTurnRef.current &&
            recognitionRef.current === recognition
          ) {
            try {
              recognition.start();
            } catch {
              speechRecUnsupportedRef.current = true;
              recognitionRef.current = null;
              void startFallbackRecorder();
            }
          }
        }, 120);
      }
    };

    try {
      recognition.start();
    } catch {
      void startFallbackRecorder();
    }
  }, [
    commitUserSpeech,
    startFallbackRecorder,
    stopListening,
    updateStatus,
    upsertLiveTranscript,
  ]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const startMicMonitor = useCallback((stream: MediaStream) => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    pcmSampleRateRef.current = ctx.sampleRate || 48000;

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    analyserRef.current = analyser;

    // Capture raw PCM samples in memory so we can emit 100% valid WAV chunks every 800ms
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    processor.onaudioprocess = (e) => {
      if (isPcmRecordingRef.current && statusRef.current === 'listening' && !isMutedRef.current) {
        const input = e.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
      }
    };
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);
    pcmProcessorRef.current = processor;

    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (!isCallActiveRef.current || !analyserRef.current) return;
      analyserRef.current.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      const level = isMutedRef.current ? 0 : Math.min(100, Math.round((avg / 128) * 100));
      setMicLevel(level);

      // If SpeechRecognition is active but hasn't produced text after 2.2s of voice,
      // switch to MediaRecorder for this turn without permanently disabling SpeechRecognition
      if (recognitionRef.current && statusRef.current === 'listening' && !isMutedRef.current) {
        if (level > 14 && !hasSpokenInTurnRef.current) {
          if (!voiceDetectedAtRef.current) {
            voiceDetectedAtRef.current = Date.now();
          } else if (Date.now() - voiceDetectedAtRef.current > 1500) {
            speechRecUnsupportedRef.current = true;
            const deadRec = recognitionRef.current;
            recognitionRef.current = null;
            deadRec.onresult = null;
            deadRec.onend = null;
            deadRec.onerror = null;
            try {
              deadRec.abort();
            } catch {
              // Ignore
            }
            voiceDetectedAtRef.current = null;
            startFallbackRecorder();
            hasSpokenInTurnRef.current = true;
          }
        } else if (hasSpokenInTurnRef.current) {
          voiceDetectedAtRef.current = null;
        }
      }

      if (!recognitionRef.current && statusRef.current === 'listening' && !isMutedRef.current) {
        if (level > 12) {
          hasSpokenInTurnRef.current = true;
          if (noSpeechNudgeTimerRef.current) {
            clearTimeout(noSpeechNudgeTimerRef.current);
            noSpeechNudgeTimerRef.current = null;
          }
          if (silenceTimerRef.current) {
            clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = null;
          }
        } else if (hasSpokenInTurnRef.current && !silenceTimerRef.current) {
          silenceTimerRef.current = setTimeout(() => {
            if (isPcmRecordingRef.current && statusRef.current === 'listening') {
              void commitPcmTurn();
            }
          }, 5000);
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [commitPcmTurn, startFallbackRecorder]);

  const buildFullSystemPrompt = useCallback(
    (jobRole: string, interviewType: string, candidateName: string, experienceLevel: string) =>
      buildInterviewPrompt({
        candidateName,
        jobRole,
        experienceLevel,
        interviewType: interviewType as 'behavioral' | 'technical' | 'systemDesign' | 'hr',
      }) +
      `\n\nSTUDENT COACHING MODE:\n• Be encouraging, supportive, and helpful for a student practicing for interviews.\n• If the student asks for a hint or seems stuck, give a brief 1-2 sentence guiding hint without giving away the full answer.\n• If the student says goodbye, "bye", or asks to wrap up/end the interview, respond neatly in 1-2 warm sentences thanking them for their time and wishing them the best—do NOT ask another question.\n• NEVER say "Welcome back" after the candidate answers a question.`,
    []
  );

  const unlockSpeechSynthesis = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0 && !lockedVoiceRef.current) {
        lockedVoiceRef.current = selectLockedMaleVoice(voices);
      }
      const warmup = new SpeechSynthesisUtterance('');
      warmup.volume = 0;
      window.speechSynthesis.speak(warmup);
    }
  }, []);

  const startCall = useCallback(
    async (
      jobRole: string,
      interviewType: string,
      candidateName: string,
      experienceLevel: string,
      priorEntries?: LiveTranscriptEntry[]
    ) => {
      try {
        setError(null);
        isPausedRef.current = false;
        pendingEndAfterReplyRef.current = false;
        updateStatus('connecting');
        unlockSpeechSynthesis();

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;

        systemPromptRef.current = buildFullSystemPrompt(
          jobRole,
          interviewType,
          candidateName,
          experienceLevel
        );

        isCallActiveRef.current = true;
        setIsCallActive(true);
        startMicMonitor(stream);

        if (priorEntries && priorEntries.length > 0) {
          setTranscript(priorEntries);
          messagesRef.current = priorEntries.map((e) => {
            const raw = e.transcript || e.text;
            return {
              role: e.role === 'assistant' ? 'assistant' : 'user',
              content: e.role === 'assistant' ? stripWelcomeBackPrefix(raw) : raw,
            };
          });
          await requestAIReply(
            `I am back to resume the interview from where we left off. Say "Welcome back ${candidateName}!" ONCE right now and continue with the next relevant question. Do NOT say "Welcome back" in future turns.`,
            { hideFromTranscript: true }
          );
        } else {
          setTranscript([]);
          messagesRef.current = [];
          await requestAIReply();
        }
      } catch (err) {
        console.error('Failed to start Gemini interview:', err);
        cleanupAll();
        updateStatus('idle');
        setIsCallActive(false);
        setError(
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Microphone access is required for the live voice interview.'
            : 'Failed to start voice interview. Please check your microphone and try again.'
        );
      }
    },
    [
      buildFullSystemPrompt,
      cleanupAll,
      requestAIReply,
      startMicMonitor,
      unlockSpeechSynthesis,
      updateStatus,
    ]
  );

  const pauseCall = useCallback(() => {
    if (!isCallActiveRef.current) return;
    isPausedRef.current = true;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    stopListening();
    stopAudioPlayback();
    isProcessingTurnRef.current = false;
    updateStatus('paused');
  }, [stopAudioPlayback, stopListening, updateStatus]);

  const resumeCall = useCallback(
    async (candidateName?: string) => {
      if (!isCallActiveRef.current || !isPausedRef.current) return;
      isPausedRef.current = false;
      unlockSpeechSynthesis();
      updateStatus('thinking');
      await requestAIReply(
        `I have resumed the interview. Say "Welcome back${candidateName ? ` ${candidateName}` : ''}!" ONCE right now and smoothly continue from where we paused. Do NOT say "Welcome back" in future turns.`,
        { hideFromTranscript: true }
      );
    },
    [requestAIReply, unlockSpeechSynthesis, updateStatus]
  );

  const endCall = useCallback(() => {
    cleanupAll();
    updateStatus('ended');
    setIsCallActive(false);
  }, [cleanupAll, updateStatus]);

  const toggleMute = useCallback(() => {
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted;
      });
    }
  }, []);

  const sendTextTurn = useCallback(
    async (text: string) => {
      if (!text.trim() || !isCallActiveRef.current || isPausedRef.current) return;
      stopAudioPlayback();
      await requestAIReply(text.trim());
    },
    [requestAIReply, stopAudioPlayback]
  );

  const requestHint = useCallback(async () => {
    if (!isCallActiveRef.current || isProcessingTurnRef.current || isPausedRef.current) {
      return;
    }
    stopAudioPlayback();
    await requestAIReply(
      'I am a bit stuck on this question. Could you give me a small hint to point me in the right direction?',
      { hideFromTranscript: true }
    );
  }, [requestAIReply, stopAudioPlayback]);

  useEffect(() => {
    return () => {
      cleanupAll();
    };
  }, [cleanupAll]);

  return {
    isCallActive,
    status,
    transcript,
    isMuted,
    micLevel,
    error,
    startCall,
    pauseCall,
    resumeCall,
    endCall,
    toggleMute,
    commitUserSpeech,
    sendTextTurn,
    requestHint,
  };
}
