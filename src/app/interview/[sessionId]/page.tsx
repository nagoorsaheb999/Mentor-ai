'use client';

import { useEffect, useState, use, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { useGeminiInterview, LiveTranscriptEntry } from '@/hooks/useGeminiInterview';
import { INTERVIEW_TYPES, InterviewType } from '@/constants/interviewTypes';
import { ThemeToggle } from '@/components/ThemeProvider';

interface SessionInfo {
  interviewType: InterviewType;
  status: string;
}

function formatTime(secs: number) {
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

// Clean SVG icons — no emojis
function IconMic({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 1 3 3v7a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
      <line x1="8" y1="22" x2="16" y2="22" />
    </svg>
  );
}

function IconFileText({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function IconX({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function IconCheck({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export default function VoiceInterviewPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = use(params);
  const { user, loading: authLoading, getToken } = useAuth();
  const router = useRouter();
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [started, setStarted] = useState(false);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showTranscript, setShowTranscript] = useState(true);
  const [typedInput, setTypedInput] = useState('');
  const [savedTranscript, setSavedTranscript] = useState<LiveTranscriptEntry[]>([]);

  const {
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
  } = useGeminiInterview({ sessionId, getToken });

  const studentTipMap: Record<InterviewType, string> = {
    behavioral: 'Tip: Use STAR — Situation, Task, Action, and measurable Result.',
    technical: 'Tip: Explain your reasoning step-by-step and mention trade-offs.',
    systemDesign: 'Tip: Clarify requirements first, then cover APIs, data model, and scaling.',
    hr: 'Tip: Connect your strengths and goals directly to the role and team.',
  };

  useEffect(() => {
    const fetchSession = async () => {
      const token = getToken();
      if (!token) return;

      try {
        const res = await fetch(`/api/interview/feedback?sessionId=${sessionId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setSessionInfo({
            interviewType: data.session.interviewType as InterviewType,
            status: data.session.status,
          });
          if (data.session.status === 'completed') {
            router.push(`/report/${sessionId}`);
          } else if (Array.isArray(data.session.transcript) && data.session.transcript.length > 0) {
            const normalized: LiveTranscriptEntry[] = data.session.transcript
              .map((entry: { role?: string; content?: string; transcript?: string; text?: string; timestamp?: number }) => {
                const text = (entry.content || entry.transcript || entry.text || '').trim();
                const role: 'assistant' | 'user' =
                  entry.role === 'ai' || entry.role === 'assistant' ? 'assistant' : 'user';
                return {
                  role,
                  transcript: text,
                  text,
                  transcriptType: 'final' as const,
                  timestamp: entry.timestamp || Date.now(),
                };
              })
              .filter((e: LiveTranscriptEntry) => e.text.length > 0);
            setSavedTranscript(normalized);
          }
        }
      } catch (e) {
        console.error('Session fetch error:', e);
      } finally {
        setSessionLoading(false);
      }
    };

    if (user) fetchSession();
  }, [user, sessionId, getToken, router]);

  // Timer (pauses when interview is paused)
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isCallActive && status !== 'paused') {
      interval = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    }
    return () => clearInterval(interval);
  }, [isCallActive, status]);

  const handleStart = async () => {
    setStarted(true);
    await startCall(
      user?.jobRole || 'Software Engineer',
      sessionInfo?.interviewType || 'behavioral',
      user?.name || 'Candidate',
      user?.experienceLevel || 'Mid-level',
      savedTranscript.length > 0 ? savedTranscript : undefined
    );
  };

  const [isGeneratingFeedback, setIsGeneratingFeedback] = useState(false);
  const forceEnded = useRef(false);
  const hasConnected = useRef(false);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll transcript
  useEffect(() => {
    if (showTranscript && transcriptEndRef.current) {
      transcriptEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [transcript, showTranscript]);

  useEffect(() => {
    if (isCallActive) {
      hasConnected.current = true;
    }
  }, [isCallActive]);

  const handleEndConfirm = async () => {
    setShowEndConfirm(false);
    endCall();
    // If there is a transcript, let the feedback effect generate the report; otherwise go to dashboard
    if (transcript.length === 0) {
      forceEnded.current = true;
      router.push('/dashboard');
    }
  };

  useEffect(() => {
    if (started && hasConnected.current && !isCallActive && !forceEnded.current) {
      const generateFeedbackAndRedirect = async () => {
        if (transcript.length === 0) {
          router.push(`/dashboard`);
          return;
        }

        setIsGeneratingFeedback(true);
        const token = getToken();
        let feedbackData = null;

        try {
          const transcriptText = transcript
            .map((t) => `${t.role === 'assistant' ? 'Interviewer' : 'Candidate'}: ${t.transcript || t.text}`)
            .join('\n');

          const geminiRes = await fetch('/api/gemini/feedback', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              transcriptText,
              interviewType: sessionInfo?.interviewType || 'behavioral',
              jobRole: user?.jobRole || 'Software Engineer',
            }),
          });

          if (geminiRes.ok) {
            const geminiData = await geminiRes.json();
            feedbackData = geminiData.feedback;
          }
        } catch (e) {
          console.error('Failed to generate feedback via Gemini', e);
        }

        try {
          await fetch('/api/interview/feedback', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              sessionId,
              transcript: transcript,
              ...(feedbackData ? { feedback: feedbackData } : {})
            })
          });
        } catch (e) {
          console.error('Failed to save session data to database', e);
        }

        setIsGeneratingFeedback(false);
        router.push(`/report/${sessionId}`);
      };

      generateFeedbackAndRedirect();
    }
  }, [isCallActive, started, transcript, sessionInfo, user, sessionId, getToken, router]);

  if (authLoading || sessionLoading || isGeneratingFeedback) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem' }}>
        <div className="loader" />
        {isGeneratingFeedback && (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Generating your feedback report...</p>
        )}
      </div>
    );
  }

  return (
    <div className="interview-room">

      {/* Header */}
      <header className="top-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {!started && (
            <Link href="/dashboard" className="btn-back">
              <span className="back-arrow">←</span>
              <span className="btn-back-label">Dashboard</span>
            </Link>
          )}
          <div className="brand-logo">
            <IconMic size={16} />
            <span>Interview in Progress</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <ThemeToggle />
          <div style={{ fontWeight: 600, fontSize: '1rem', fontFamily: 'monospace', color: 'var(--text-primary)' }}>
            {formatTime(elapsedSeconds)}
          </div>
        </div>
      </header>

      {/* Body */}
      <div className="interview-body">
        <main className="interview-main" style={{ position: 'relative' }}>

          {/* End confirm overlay */}
          {showEndConfirm && (
            <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
              <div className="card" style={{ maxWidth: 380, width: '100%', textAlign: 'center' }}>
                <h3 style={{ marginBottom: '0.75rem', fontSize: '1.1rem' }}>End interview?</h3>
                <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem', fontSize: '0.9rem', lineHeight: 1.6 }}>
                  Are you sure you want to finish? We&apos;ll generate your feedback report immediately.
                </p>
                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
                  <button className="btn btn-secondary" onClick={() => setShowEndConfirm(false)}>Cancel</button>
                  <button className="btn" onClick={handleEndConfirm} style={{ background: 'var(--accent-red)', color: 'white' }}>
                    End interview
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Pre-start screen */}
          {!started ? (
            <div className="interview-prestart">
              {/* Alex portrait */}
              <div className="interview-prestart-photo">
                <div style={{ borderRadius: 16, overflow: 'hidden', boxShadow: 'var(--shadow-lg)', border: '1px solid var(--border-card)' }}>
                  <img
                    src="/Alex.png"
                    alt="Alex — AI Interviewer"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top center', display: 'block' }}
                  />
                </div>
                <div style={{ textAlign: 'center', marginTop: '0.85rem' }}>
                  <div style={{ fontWeight: 600, fontSize: '1rem', color: 'var(--text-primary)' }}>Alex</div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.82rem', marginTop: '0.15rem' }}>Senior AI Interviewer</div>
                </div>
              </div>

              {/* Info & Start */}
              <div className="interview-prestart-info">
                <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', marginBottom: '0.75rem', lineHeight: 1.25, fontWeight: 700 }}>
                  Ready for your interview?
                </h1>
                <p style={{ color: 'var(--text-secondary)', marginBottom: '1.75rem', lineHeight: 1.7, fontSize: '0.95rem' }}>
                  Hi <strong>{user?.name}</strong>, I&apos;ll be conducting your{' '}
                  <strong>{INTERVIEW_TYPES[sessionInfo?.interviewType || 'behavioral']?.label}</strong> interview today.
                  Just talk naturally — I&apos;ll guide you through the whole session.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '2rem' }}>
                  {[
                    'Voice-based live interview',
                    'Real-time AI feedback after session',
                    'Professional scoring on 4 key skills',
                  ].map(f => (
                    <div key={f} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                      <span style={{ color: 'var(--accent-green)', flexShrink: 0, display: 'flex' }}>
                        <IconCheck size={15} />
                      </span>
                      {f}
                    </div>
                  ))}
                </div>

                <button onClick={handleStart} className="btn btn-primary btn-lg" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <IconMic size={16} />
                  {savedTranscript.length > 0 ? 'Resume Interview' : 'Start Interview'}
                </button>
                {savedTranscript.length > 0 && (
                  <p style={{ marginTop: '0.75rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {savedTranscript.length} previous messages found — Alex will welcome you back and continue from where you left off.
                  </p>
                )}
              </div>
            </div>
          ) : (
            /* Active call screen */
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, width: '100%', gap: '1.5rem', padding: '1rem' }}>

              {/* Alex avatar ring */}
              <div style={{ position: 'relative', display: 'inline-block' }}>
                <div
                  className={`avatar-ring ${status === 'ai-speaking' ? 'speaking' : ''}`}
                  style={{ width: 200, height: 200, padding: 0, overflow: 'hidden' }}
                >
                  <img
                    src="/Alex.png"
                    alt="Alex — AI Interviewer"
                    className={status === 'ai-speaking' ? 'alex-talking' : 'alex-idle'}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top center', display: 'block' }}
                  />
                </div>
                {/* Status dot */}
                <div style={{
                  position: 'absolute', bottom: 10, right: 10,
                  width: 16, height: 16, borderRadius: '50%',
                  background: isCallActive ? 'var(--accent-green)' : 'var(--accent-amber)',
                  border: '3px solid var(--bg-primary)',
                  transition: 'background 0.4s ease',
                }} />
              </div>

              {/* Name & status */}
              <div style={{ textAlign: 'center' }}>
                <h2 style={{ fontSize: '1.4rem', marginBottom: '0.25rem', fontWeight: 700 }}>Alex</h2>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Senior AI Interviewer</div>
                <div style={{
                  marginTop: '0.6rem',
                  display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                  padding: '0.3rem 0.85rem', borderRadius: 999,
                  background: status === 'paused' ? 'rgba(193,127,62,0.12)' : isCallActive ? 'rgba(74,124,89,0.1)' : 'rgba(193,127,62,0.1)',
                  color: status === 'paused' ? 'var(--accent-amber)' : isCallActive ? 'var(--accent-green)' : 'var(--accent-amber)',
                  fontSize: '0.8rem', fontWeight: 600, transition: 'all 0.4s ease',
                }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor', display: 'inline-block' }} />
                  {status === 'ai-speaking'
                    ? 'Alex is speaking...'
                    : status === 'listening'
                    ? (isMuted ? 'Microphone muted' : 'Listening to you...')
                    : status === 'thinking'
                    ? 'Alex is preparing response...'
                    : status === 'paused'
                    ? 'Paused — click Resume to continue'
                    : status === 'ended'
                    ? 'Interview ended'
                    : 'Connecting...'}
                </div>
              </div>

              {error && (
                <div style={{ background: 'rgba(192,57,43,0.1)', color: 'var(--accent-red)', border: '1px solid rgba(192,57,43,0.2)', padding: '0.5rem 1rem', borderRadius: 8, fontSize: '0.85rem' }}>
                  {typeof error === 'string' ? error : JSON.stringify(error)}
                </div>
              )}

              {/* Controls */}
              <div className="interview-controls">
                <button
                  className="btn btn-secondary interview-ctrl-btn"
                  onClick={() => setShowTranscript(t => !t)}
                >
                  <IconFileText size={15} />
                  <span>{showTranscript ? 'Hide Transcript' : 'Transcript'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleMute}
                  title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                  className="mic-btn mic-btn-recording"
                  style={{
                    border: 'none',
                    cursor: 'pointer',
                    background: isMuted ? 'var(--accent-red)' : isCallActive ? 'var(--accent-green)' : 'var(--accent-amber)',
                    boxShadow: status === 'listening' && !isMuted
                      ? `0 0 0 ${Math.min(16, 4 + Math.round(micLevel / 8))}px rgba(74, 124, 89, 0.25)`
                      : undefined,
                    transition: 'box-shadow 0.12s ease, background 0.2s ease',
                  }}
                >
                  <IconMic size={24} />
                </button>

                {status === 'paused' ? (
                  <button
                    type="button"
                    className="btn btn-primary interview-ctrl-btn"
                    onClick={() => void resumeCall(user?.name)}
                    title="Resume interview from where you stopped"
                  >
                    <IconCheck size={15} />
                    <span>Resume Interview</span>
                  </button>
                ) : (
                  <>
                    {status === 'listening' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary interview-ctrl-btn"
                          onClick={commitUserSpeech}
                          title="Send your current answer right away"
                        >
                          <IconCheck size={15} />
                          <span>Done Speaking</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary interview-ctrl-btn"
                          onClick={() => void requestHint()}
                          title="Ask Alex for a helpful hint"
                        >
                          <span>Need a Hint</span>
                        </button>
                      </>
                    )}
                    {isCallActive && (
                      <button
                        type="button"
                        className="btn btn-secondary interview-ctrl-btn"
                        onClick={pauseCall}
                        title="Pause interview and resume later"
                      >
                        <span>Pause</span>
                      </button>
                    )}
                  </>
                )}

                <button
                  className="btn interview-ctrl-btn"
                  style={{ color: 'var(--accent-red)', borderColor: 'var(--border-card)', background: 'var(--bg-card)' }}
                  onClick={() => setShowEndConfirm(true)}
                >
                  <IconX size={15} />
                  <span>End Call</span>
                </button>
              </div>

              {/* Student Coaching Tip */}
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: '0.75rem', marginTop: '0.25rem' }}>
                <div style={{
                  fontSize: '0.8rem',
                  color: 'var(--text-secondary)',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-card)',
                  padding: '0.4rem 0.85rem',
                  borderRadius: 999,
                }}>
                  {studentTipMap[sessionInfo?.interviewType || 'behavioral']}
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Transcript panel */}
        <aside
          id="transcript-panel"
          className="transcript-panel"
          style={{ display: showTranscript ? 'flex' : 'none' }}
        >
          <div className="transcript-header">
            <span>Live Transcript</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--accent-green)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <span className="status-dot" style={{ background: 'var(--accent-green)' }} />
                Live
              </span>
              <button
                type="button"
                onClick={() => setShowTranscript(false)}
                className="btn-transcript-close"
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', padding: '0.2rem' }}
                aria-label="Close transcript"
              >
                <IconX size={16} />
              </button>
            </div>
          </div>
          <div className="transcript-list">
            {transcript.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem', paddingTop: '1rem' }}>
                Conversation will appear here...
              </div>
            ) : (
              transcript.map((entry, i) => (
                <div key={i} className="transcript-entry" style={{ display: 'flex', flexDirection: 'column', alignItems: entry.role === 'user' ? 'flex-end' : 'flex-start' }}>
                  <div className="transcript-role" style={{ color: entry.role === 'assistant' ? 'var(--accent-primary)' : 'var(--text-muted)' }}>
                    {entry.role === 'assistant' ? 'Alex' : 'You'}
                  </div>
                  <div style={{
                    background: entry.role === 'assistant' ? 'var(--accent-secondary)' : 'var(--bg-secondary)',
                    padding: '0.6rem 0.85rem',
                    borderRadius: 10,
                    border: '1px solid var(--border-card)',
                    maxWidth: '85%',
                    fontSize: '0.85rem',
                    color: 'var(--text-primary)',
                    lineHeight: 1.55,
                    opacity: entry.transcriptType === 'partial' ? 0.85 : 1,
                    fontStyle: entry.transcriptType === 'partial' ? 'italic' : 'normal',
                  }}>
                    {entry.transcript || entry.text}
                    {entry.transcriptType === 'partial' && ' ...'}
                  </div>
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>
          {isCallActive && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!typedInput.trim()) return;
                void sendTextTurn(typedInput);
                setTypedInput('');
              }}
              style={{
                display: 'flex',
                gap: '0.5rem',
                padding: '0.75rem',
                borderTop: '1px solid var(--border-card)',
                background: 'var(--bg-card)',
              }}
            >
              <input
                type="text"
                className="form-input"
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                placeholder="Type an answer (optional)..."
                style={{ flex: 1, fontSize: '0.85rem', padding: '0.45rem 0.75rem' }}
              />
              <button type="submit" className="btn btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.82rem' }}>
                Send
              </button>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}
