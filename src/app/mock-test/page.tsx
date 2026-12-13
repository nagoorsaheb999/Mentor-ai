'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { Sidebar } from '@/components/Sidebar';
import { ThemeToggle } from '@/components/ThemeProvider';

interface McqQuestion {
  id: number;
  subtopic: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced';
type Stage = 'setup' | 'quiz' | 'results';

const TECHNICAL_TOPICS = [
  {
    id: 'dsa',
    title: 'Data Structures & Algorithms',
    desc: 'Arrays, trees, graphs, dynamic programming, sorting, and Big-O.',
  },
  {
    id: 'js-react',
    title: 'JavaScript, TypeScript & React',
    desc: 'Closures, event loop, promises, hooks, state, and rendering.',
  },
  {
    id: 'python-backend',
    title: 'Python & Backend Engineering',
    desc: 'APIs, REST, authentication, concurrency, caching, and architecture.',
  },
  {
    id: 'sql-db',
    title: 'SQL & Databases',
    desc: 'Joins, indexing, normalization, transactions, ACID, and NoSQL.',
  },
  {
    id: 'system-design',
    title: 'System Design & Scalability',
    desc: 'Load balancers, CDNs, message queues, sharding, and microservices.',
  },
  {
    id: 'os-networking',
    title: 'OS, Networking & Linux',
    desc: 'Processes, threads, TCP/UDP, HTTP/DNS, memory, and shell basics.',
  },
];

function formatDuration(secs: number) {
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export default function MockTestPage() {
  const { user, loading, getToken } = useAuth();
  const router = useRouter();

  const [stage, setStage] = useState<Stage>('setup');
  const [selectedTopic, setSelectedTopic] = useState(TECHNICAL_TOPICS[0].title);
  const [customTopic, setCustomTopic] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty>('Intermediate');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [questions, setQuestions] = useState<McqQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router]);

  useEffect(() => {
    if (stage !== 'quiz') return;
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [stage]);

  const handleStartTest = async () => {
    const token = getToken();
    if (!token) return;

    const topicToUse = customTopic.trim() || selectedTopic;
    setGenerating(true);
    setError(null);

    try {
      const res = await fetch('/api/gemini/mock-test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          topic: topicToUse,
          difficulty,
          jobRole: user?.jobRole,
        }),
      });

      const data = await res.json();
      if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error(data.error || 'Could not generate mock test questions.');
      }

      setQuestions(data.questions);
      setAnswers({});
      setCurrentIndex(0);
      setElapsedSeconds(0);
      setStage('quiz');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate mock test.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectOption = (qIndex: number, optionIndex: number) => {
    setAnswers((prev) => ({ ...prev, [qIndex]: optionIndex }));
  };

  const handleSubmitTest = async () => {
    setStage('results');

    const token = getToken();
    if (!token || questions.length === 0) return;

    const total = questions.length;
    const correct = questions.reduce(
      (acc, q, idx) => (answers[idx] === q.correctIndex ? acc + 1 : acc),
      0
    );
    const percent = Math.round((correct / total) * 100);
    const stringAnswers: Record<string, number> = {};
    Object.entries(answers).forEach(([k, v]) => {
      stringAnswers[k] = v;
    });

    try {
      await fetch('/api/mock-test/history', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          topic: customTopic.trim() || selectedTopic,
          difficulty,
          totalQuestions: total,
          correctCount: correct,
          scorePercent: percent,
          elapsedSeconds,
          questions,
          answers: stringAnswers,
        }),
      });
    } catch (err) {
      console.error('Failed to save mock test attempt:', err);
    }
  };

  const handleReset = () => {
    setStage('setup');
    setQuestions([]);
    setAnswers({});
    setCurrentIndex(0);
    setElapsedSeconds(0);
    setError(null);
  };

  if (loading || !user) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="loader" />
      </div>
    );
  }

  const activeTopicLabel = customTopic.trim() || selectedTopic;
  const answeredCount = Object.keys(answers).length;
  const correctCount = questions.reduce(
    (acc, q, idx) => (answers[idx] === q.correctIndex ? acc + 1 : acc),
    0
  );
  const scorePercent = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;
  const currentQuestion = questions[currentIndex];

  return (
    <div className="app-layout">
      <Sidebar />

      <main className="main-content">
        <header className="top-header">
          <div className="top-header-brand">
            <span style={{ color: 'var(--accent-primary)' }}>▲</span>
            <span style={{ fontWeight: 700, fontSize: '1rem' }}>Mentor AI</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
            <ThemeToggle />
            <Link href="/profile" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--accent-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, color: 'var(--accent-primary)', fontSize: '0.9rem' }}>
                {user.name.charAt(0).toUpperCase()}
              </div>
              <span className="header-username" style={{ fontWeight: 500, fontSize: '0.9rem' }}>{user.name}</span>
            </Link>
          </div>
        </header>

        <div className="page-body-container">
          {stage === 'setup' && (
            <>
              <div className="page-header-row">
                <div>
                  <h1 style={{ fontSize: 'clamp(1.4rem, 3.5vw, 1.8rem)', marginBottom: '0.35rem' }}>
                    Technical Mock Test
                  </h1>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
                    Practice with 20 AI-generated technical MCQs and instant explanations.
                  </p>
                </div>
              </div>

              {error && (
                <div style={{ background: 'rgba(192,57,43,0.1)', color: 'var(--accent-red)', border: '1px solid rgba(192,57,43,0.2)', padding: '0.75rem 1rem', borderRadius: 10, marginBottom: '1.5rem', fontSize: '0.9rem' }}>
                  {error}
                </div>
              )}

              <div className="card" style={{ padding: 'clamp(1.25rem, 3vw, 2rem)' }}>
                <div style={{ fontWeight: 600, fontSize: '0.95rem', marginBottom: '0.9rem' }}>
                  1. Choose a Technical Topic
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem', marginBottom: '1.5rem' }}>
                  {TECHNICAL_TOPICS.map((t) => {
                    const active = !customTopic.trim() && selectedTopic === t.title;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setCustomTopic('');
                          setSelectedTopic(t.title);
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '1rem',
                          borderRadius: 12,
                          border: active ? '2px solid var(--accent-primary)' : '1px solid var(--border-card)',
                          background: active ? 'var(--accent-secondary)' : 'var(--bg-primary)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: '0.92rem', color: 'var(--text-primary)', marginBottom: '0.3rem' }}>
                          {t.title}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                          {t.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="form-group" style={{ marginBottom: '1.75rem' }}>
                  <label className="form-label" style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    Or enter a custom technical topic (optional)
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    placeholder="e.g., Next.js App Router, Docker & Kubernetes, Java Spring Boot..."
                  />
                </div>

                <div style={{ fontWeight: 600, fontSize: '0.95rem', marginBottom: '0.75rem' }}>
                  2. Select Difficulty
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', marginBottom: '2rem' }}>
                  {(['Beginner', 'Intermediate', 'Advanced'] as Difficulty[]).map((level) => {
                    const active = difficulty === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setDifficulty(level)}
                        className={active ? 'btn btn-primary' : 'btn btn-secondary'}
                        style={{ minWidth: 120 }}
                      >
                        {level}
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', borderTop: '1px solid var(--border-card)', paddingTop: '1.25rem' }}>
                  <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                    20 Multiple-Choice Questions • <strong>{activeTopicLabel}</strong> ({difficulty})
                  </div>
                  <button
                    type="button"
                    onClick={handleStartTest}
                    disabled={generating}
                    className="btn btn-primary btn-lg"
                  >
                    {generating ? 'Generating 20 Questions...' : 'Start 20-Question Mock Test'}
                  </button>
                </div>
              </div>
            </>
          )}

          {stage === 'quiz' && currentQuestion && (
            <>
              <div className="page-header-row" style={{ marginBottom: '1.25rem' }}>
                <div>
                  <h1 style={{ fontSize: '1.35rem', marginBottom: '0.25rem' }}>{activeTopicLabel}</h1>
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    {difficulty} • {answeredCount} of {questions.length} answered
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{ fontFamily: 'monospace', fontWeight: 600, fontSize: '1rem', padding: '0.35rem 0.75rem', borderRadius: 8, background: 'var(--bg-card)', border: '1px solid var(--border-card)' }}>
                    {formatDuration(elapsedSeconds)}
                  </span>
                  <button type="button" onClick={handleSubmitTest} className="btn btn-primary">
                    Submit Test
                  </button>
                </div>
              </div>

              {/* Progress bar */}
              <div style={{ width: '100%', height: 6, borderRadius: 999, background: 'var(--bg-secondary)', overflow: 'hidden', marginBottom: '1.25rem' }}>
                <div
                  style={{
                    width: `${((currentIndex + 1) / questions.length) * 100}%`,
                    height: '100%',
                    background: 'var(--accent-primary)',
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>

              {/* Question navigator pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '1.5rem' }}>
                {questions.map((q, idx) => {
                  const isCurrent = idx === currentIndex;
                  const isAnswered = answers[idx] !== undefined;
                  return (
                    <button
                      key={q.id ?? idx}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        border: isCurrent ? '2px solid var(--accent-primary)' : '1px solid var(--border-card)',
                        background: isCurrent
                          ? 'var(--accent-primary)'
                          : isAnswered
                          ? 'var(--accent-secondary)'
                          : 'var(--bg-card)',
                        color: isCurrent
                          ? 'white'
                          : isAnswered
                          ? 'var(--accent-primary)'
                          : 'var(--text-secondary)',
                        fontWeight: 600,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                      }}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              {/* Active Question Card */}
              <div className="card" style={{ padding: 'clamp(1.25rem, 3vw, 2rem)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--accent-primary)' }}>
                    Question {currentIndex + 1} of {questions.length}
                  </span>
                  {currentQuestion.subtopic && (
                    <span className="badge">{currentQuestion.subtopic}</span>
                  )}
                </div>

                <h2 style={{ fontSize: '1.15rem', lineHeight: 1.5, marginBottom: '1.5rem', fontWeight: 600 }}>
                  {currentQuestion.question}
                </h2>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.75rem' }}>
                  {currentQuestion.options.map((opt, optIdx) => {
                    const selected = answers[currentIndex] === optIdx;
                    const letter = String.fromCharCode(65 + optIdx);
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => handleSelectOption(currentIndex, optIdx)}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '0.85rem',
                          textAlign: 'left',
                          padding: '0.95rem 1.1rem',
                          borderRadius: 10,
                          border: selected ? '2px solid var(--accent-primary)' : '1px solid var(--border-card)',
                          background: selected ? 'var(--accent-secondary)' : 'var(--bg-primary)',
                          cursor: 'pointer',
                          color: 'var(--text-primary)',
                          fontSize: '0.95rem',
                          lineHeight: 1.45,
                        }}
                      >
                        <span
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: '50%',
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            background: selected ? 'var(--accent-primary)' : 'var(--bg-card)',
                            color: selected ? 'white' : 'var(--text-secondary)',
                            border: '1px solid var(--border-card)',
                          }}
                        >
                          {letter}
                        </span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-card)', paddingTop: '1.25rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  >
                    ← Previous
                  </button>

                  {currentIndex < questions.length - 1 ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                    >
                      Next →
                    </button>
                  ) : (
                    <button type="button" className="btn btn-primary" onClick={handleSubmitTest}>
                      Finish &amp; See Results
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {stage === 'results' && (
            <>
              <div className="page-header-row">
                <div>
                  <h1 style={{ fontSize: 'clamp(1.4rem, 3.5vw, 1.8rem)', marginBottom: '0.3rem' }}>
                    Mock Test Results
                  </h1>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
                    {activeTopicLabel} • {difficulty} • Completed in {formatDuration(elapsedSeconds)}
                  </p>
                </div>
                <button type="button" onClick={handleReset} className="btn btn-primary">
                  Take Another Mock Test
                </button>
              </div>

              <div className="stats-row" style={{ marginBottom: '2rem' }}>
                <div className="card stat-card">
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '0.35rem' }}>Score</div>
                  <div style={{ fontSize: '1.85rem', fontWeight: 700, color: scorePercent >= 70 ? 'var(--accent-green)' : scorePercent >= 50 ? 'var(--accent-amber)' : 'var(--accent-red)' }}>
                    {scorePercent}%
                  </div>
                </div>
                <div className="card stat-card">
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '0.35rem' }}>Correct Answers</div>
                  <div style={{ fontSize: '1.85rem', fontWeight: 700 }}>
                    {correctCount} / {questions.length}
                  </div>
                </div>
                <div className="card stat-card">
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '0.35rem' }}>Time Taken</div>
                  <div style={{ fontSize: '1.85rem', fontWeight: 700 }}>{formatDuration(elapsedSeconds)}</div>
                </div>
              </div>

              <h2 style={{ fontSize: '1.2rem', marginBottom: '1rem' }}>Detailed Answer Review (20 Questions)</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {questions.map((q, idx) => {
                  const userChoice = answers[idx];
                  const isCorrect = userChoice === q.correctIndex;
                  return (
                    <div key={q.id ?? idx} className="card" style={{ padding: '1.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                          Q{idx + 1} {q.subtopic ? `• ${q.subtopic}` : ''}
                        </span>
                        <span
                          className="badge"
                          style={{
                            background: isCorrect ? 'rgba(74,124,89,0.12)' : 'rgba(192,57,43,0.12)',
                            color: isCorrect ? 'var(--accent-green)' : 'var(--accent-red)',
                          }}
                        >
                          {isCorrect ? 'Correct' : userChoice === undefined ? 'Unanswered' : 'Incorrect'}
                        </span>
                      </div>

                      <div style={{ fontWeight: 600, marginBottom: '0.75rem', lineHeight: 1.5 }}>
                        {q.question}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '0.85rem' }}>
                        {q.options.map((opt, optIdx) => {
                          const isRightOption = optIdx === q.correctIndex;
                          const isUserPick = optIdx === userChoice;
                          const letter = String.fromCharCode(65 + optIdx);

                          let borderColor = 'var(--border-card)';
                          let bg = 'var(--bg-primary)';
                          if (isRightOption) {
                            borderColor = 'var(--accent-green)';
                            bg = 'rgba(74,124,89,0.08)';
                          } else if (isUserPick && !isRightOption) {
                            borderColor = 'var(--accent-red)';
                            bg = 'rgba(192,57,43,0.08)';
                          }

                          return (
                            <div
                              key={optIdx}
                              style={{
                                padding: '0.55rem 0.85rem',
                                borderRadius: 8,
                                border: `1px solid ${borderColor}`,
                                background: bg,
                                fontSize: '0.88rem',
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: '0.5rem',
                              }}
                            >
                              <span><strong>{letter}.</strong> {opt}</span>
                              {isRightOption && <span style={{ color: 'var(--accent-green)', fontWeight: 600, fontSize: '0.8rem' }}>Correct</span>}
                              {isUserPick && !isRightOption && <span style={{ color: 'var(--accent-red)', fontWeight: 600, fontSize: '0.8rem' }}>Your answer</span>}
                            </div>
                          );
                        })}
                      </div>

                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', background: 'var(--bg-secondary)', padding: '0.65rem 0.85rem', borderRadius: 8, lineHeight: 1.5 }}>
                        <strong>Explanation:</strong> {q.explanation}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
