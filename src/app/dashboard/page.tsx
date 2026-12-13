'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { INTERVIEW_TYPES, InterviewType } from '@/constants/interviewTypes';
import { ThemeToggle } from '@/components/ThemeProvider';
import { Sidebar } from '@/components/Sidebar';

interface Session {
  id: string;
  startedAt: string;
  endedAt?: string;
  interviewType: InterviewType;
  status: string;
  feedback?: {
    overallScore: number;
    communicationScore?: number;
    technicalScore?: number;
    problemSolvingScore?: number;
    confidenceScore?: number;
  };
}

interface MockTestAttempt {
  id: string;
  topic: string;
  difficulty: string;
  totalQuestions: number;
  correctCount: number;
  scorePercent: number;
  elapsedSeconds: number;
  createdAt: string;
}

function formatDuration(secs: number) {
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function getScoreColor(score: number) {
  if (score >= 75) return 'var(--accent-green)';
  if (score >= 50) return 'var(--accent-amber)';
  return 'var(--accent-red)';
}

function getScoreBg(score: number) {
  if (score >= 75) return 'rgba(74, 124, 89, 0.12)';
  if (score >= 50) return 'rgba(193, 127, 62, 0.12)';
  return 'rgba(192, 57, 43, 0.12)';
}

export default function DashboardPage() {
  const { user, loading, getToken } = useAuth();
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [mockAttempts, setMockAttempts] = useState<MockTestAttempt[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router]);

  useEffect(() => {
    const fetchDashboardData = async () => {
      const token = getToken();
      if (!token) return;

      try {
        const [interviewRes, mockRes] = await Promise.all([
          fetch('/api/interview/history', {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch('/api/mock-test/history', {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (interviewRes.ok) {
          const data = await interviewRes.json();
          const sorted = (data.sessions || []).sort((a: Session, b: Session) => {
            const timeA = new Date(a.endedAt || a.startedAt).getTime();
            const timeB = new Date(b.endedAt || b.startedAt).getTime();
            return timeB - timeA;
          });
          setSessions(sorted);
        }

        if (mockRes.ok) {
          const mockData = await mockRes.json();
          setMockAttempts(mockData.attempts || []);
        }
      } catch (e) {
        console.error('Failed to fetch dashboard data:', e);
      } finally {
        setDataLoading(false);
      }
    };

    if (user) fetchDashboardData();
  }, [user, getToken]);

  if (loading || !user) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="loader" />
      </div>
    );
  }

  const scoredSessions = sessions.filter((s) => s.feedback?.overallScore !== undefined);
  const completedSessions = sessions.filter((s) => s.status === 'completed');

  const avgInterviewScore =
    scoredSessions.length > 0
      ? Math.round(
          scoredSessions.reduce((acc, s) => acc + (s.feedback?.overallScore || 0), 0) /
            scoredSessions.length
        )
      : 0;

  const avgMockScore =
    mockAttempts.length > 0
      ? Math.round(
          mockAttempts.reduce((acc, m) => acc + m.scorePercent, 0) / mockAttempts.length
        )
      : 0;

  const allScores = [
    ...scoredSessions.map((s) => s.feedback?.overallScore || 0),
    ...mockAttempts.map((m) => m.scorePercent),
  ];
  const bestOverallScore = allScores.length > 0 ? Math.max(...allScores) : 0;

  const latestFeedback = scoredSessions[0]?.feedback;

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
          {/* Welcome Banner */}
          <div
            className="card"
            style={{
              padding: 'clamp(1.25rem, 3vw, 1.75rem)',
              marginBottom: '1.75rem',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '1.25rem',
              background: 'linear-gradient(135deg, var(--bg-card) 0%, var(--accent-secondary) 100%)',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                <span className="badge" style={{ background: 'var(--bg-card)', color: 'var(--accent-primary)', border: '1px solid var(--border-card)' }}>
                  {user.jobRole}
                </span>
                <span className="badge" style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border-card)' }}>
                  {user.experienceLevel}
                </span>
              </div>
              <h1 style={{ fontSize: 'clamp(1.4rem, 3.2vw, 1.85rem)', marginBottom: '0.3rem' }}>
                Welcome back, {user.name}
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
                Track your live voice interviews and 20-question technical mock tests in one place.
              </p>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <Link href="/mock-test" className="btn btn-secondary">
                Take 20-MCQ Mock Test
              </Link>
              <Link href="/interview" className="btn btn-primary">
                Start Voice Interview
              </Link>
            </div>
          </div>

          {/* 4-Card KPI Summary */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '1rem',
              marginBottom: '1.75rem',
            }}
          >
            <div className="card stat-card" style={{ padding: '1.25rem' }}>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem' }}>
                Voice Interviews
              </div>
              <div style={{ fontSize: '1.9rem', fontWeight: 700, lineHeight: 1.1 }}>
                {completedSessions.length}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>
                {avgInterviewScore > 0 ? `Avg score: ${avgInterviewScore}%` : 'No scored interviews yet'}
              </div>
            </div>

            <div className="card stat-card" style={{ padding: '1.25rem' }}>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem' }}>
                Mock Tests Attempted
              </div>
              <div style={{ fontSize: '1.9rem', fontWeight: 700, lineHeight: 1.1 }}>
                {mockAttempts.length}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>
                {avgMockScore > 0 ? `Avg MCQ score: ${avgMockScore}%` : '20 questions per test'}
              </div>
            </div>

            <div className="card stat-card" style={{ padding: '1.25rem' }}>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem' }}>
                Best Overall Score
              </div>
              <div style={{ fontSize: '1.9rem', fontWeight: 700, lineHeight: 1.1, color: bestOverallScore > 0 ? getScoreColor(bestOverallScore) : 'var(--text-primary)' }}>
                {bestOverallScore > 0 ? `${bestOverallScore}%` : '—'}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>
                Across interviews &amp; MCQs
              </div>
            </div>

            <div className="card stat-card" style={{ padding: '1.25rem' }}>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem' }}>
                Total Practice Runs
              </div>
              <div style={{ fontSize: '1.9rem', fontWeight: 700, lineHeight: 1.1 }}>
                {sessions.length + mockAttempts.length}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>
                Keep practicing consistently
              </div>
            </div>
          </div>

          {/* Latest Skill Snapshot (shown when user has scored interview feedback) */}
          {latestFeedback && (
            <div className="card" style={{ padding: '1.35rem', marginBottom: '1.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                <h2 style={{ fontSize: '1.05rem' }}>Latest Interview Skill Breakdown</h2>
                <Link href={`/report/${scoredSessions[0].id}`} style={{ fontSize: '0.84rem', color: 'var(--accent-primary)', fontWeight: 600 }}>
                  Full Report →
                </Link>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
                {[
                  { label: 'Communication', val: latestFeedback.communicationScore },
                  { label: 'Technical', val: latestFeedback.technicalScore },
                  { label: 'Problem Solving', val: latestFeedback.problemSolvingScore },
                  { label: 'Confidence', val: latestFeedback.confidenceScore },
                ]
                  .filter((item) => typeof item.val === 'number')
                  .map((item) => {
                    const score = Math.round(item.val || 0);
                    return (
                      <div key={item.label} style={{ background: 'var(--bg-primary)', padding: '0.85rem 1rem', borderRadius: 10, border: '1px solid var(--border-card)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.83rem', marginBottom: '0.45rem' }}>
                          <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{item.label}</span>
                          <span style={{ fontWeight: 700, color: getScoreColor(score) }}>{score}%</span>
                        </div>
                        <div style={{ width: '100%', height: 6, borderRadius: 999, background: 'var(--bg-secondary)', overflow: 'hidden' }}>
                          <div style={{ width: `${score}%`, height: '100%', background: getScoreColor(score), borderRadius: 999 }} />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* 2-Column Neat Activity Grid: Voice Interviews + Mock Test Attempts */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
              gap: '1.5rem',
              alignItems: 'start',
            }}
          >
            {/* Left: Voice Interviews */}
            <section className="card" style={{ padding: '1.35rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem' }}>
                <div>
                  <h2 style={{ fontSize: '1.1rem', marginBottom: '0.15rem' }}>Voice Interviews</h2>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Your recent live sessions with Alex</p>
                </div>
                <Link href="/history" style={{ color: 'var(--accent-primary)', fontSize: '0.85rem', fontWeight: 600 }}>
                  View all →
                </Link>
              </div>

              {dataLoading ? (
                <div className="text-center" style={{ padding: '2rem 0' }}>
                  <div className="loader" />
                </div>
              ) : sessions.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem 1rem', background: 'var(--bg-primary)', borderRadius: 10, border: '1px dashed var(--border-card)' }}>
                  <p style={{ marginBottom: '0.9rem', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                    No voice interviews yet.
                  </p>
                  <Link href="/interview" className="btn btn-primary btn-sm">
                    Start First Interview
                  </Link>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                  {sessions.slice(0, 5).map((session) => {
                    const typeInfo = INTERVIEW_TYPES[session.interviewType] || INTERVIEW_TYPES.behavioral;
                    const score = session.feedback?.overallScore;
                    const hasScore = score !== undefined;

                    return (
                      <div
                        key={session.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.75rem',
                          padding: '0.85rem 1rem',
                          borderRadius: 10,
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-card)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                          <div className="session-icon" style={{ flexShrink: 0 }}>
                            {typeInfo.icon}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: '0.92rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {typeInfo.label} Interview
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                              {session.status === 'completed' && session.endedAt
                                ? new Date(session.endedAt).toLocaleDateString()
                                : `${new Date(session.startedAt).toLocaleDateString()} • Incomplete`}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexShrink: 0 }}>
                          {hasScore ? (
                            <span
                              className="badge"
                              style={{
                                background: getScoreBg(score),
                                color: getScoreColor(score),
                                fontWeight: 700,
                              }}
                            >
                              {Math.round(score)}%
                            </span>
                          ) : (
                            <span className="badge">
                              {session.status === 'completed' ? 'Done' : 'Active'}
                            </span>
                          )}
                          <Link href={`/report/${session.id}`} style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--accent-primary)' }}>
                            Report →
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right: Mock Test Attempts (20 MCQs) */}
            <section className="card" style={{ padding: '1.35rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem' }}>
                <div>
                  <h2 style={{ fontSize: '1.1rem', marginBottom: '0.15rem' }}>Mock Test Attempts</h2>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>20-question technical MCQ practice</p>
                </div>
                <Link href="/mock-test" style={{ color: 'var(--accent-primary)', fontSize: '0.85rem', fontWeight: 600 }}>
                  New Test →
                </Link>
              </div>

              {dataLoading ? (
                <div className="text-center" style={{ padding: '2rem 0' }}>
                  <div className="loader" />
                </div>
              ) : mockAttempts.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem 1rem', background: 'var(--bg-primary)', borderRadius: 10, border: '1px dashed var(--border-card)' }}>
                  <p style={{ marginBottom: '0.9rem', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                    You haven&apos;t attempted a 20-MCQ mock test yet.
                  </p>
                  <Link href="/mock-test" className="btn btn-primary btn-sm">
                    Attempt Mock Test
                  </Link>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                  {mockAttempts.slice(0, 5).map((attempt) => (
                    <div
                      key={attempt.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                        padding: '0.85rem 1rem',
                        borderRadius: 10,
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-card)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.92rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {attempt.topic}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: '0.2rem', flexWrap: 'wrap' }}>
                          <span>{attempt.difficulty}</span>
                          <span>•</span>
                          <span>{attempt.correctCount}/{attempt.totalQuestions} correct</span>
                          <span>•</span>
                          <span>{formatDuration(attempt.elapsedSeconds)}</span>
                          <span>•</span>
                          <span>{new Date(attempt.createdAt).toLocaleDateString()}</span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexShrink: 0 }}>
                        <span
                          className="badge"
                          style={{
                            background: getScoreBg(attempt.scorePercent),
                            color: getScoreColor(attempt.scorePercent),
                            fontWeight: 700,
                          }}
                        >
                          {attempt.scorePercent}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
