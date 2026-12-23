import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { authenticateRequest } from '@/lib/gemini';

const saveAttemptSchema = z.object({
  topic: z.string().min(1),
  difficulty: z.string().min(1),
  totalQuestions: z.number().int().min(1),
  correctCount: z.number().int().min(0),
  scorePercent: z.number().int().min(0).max(100),
  elapsedSeconds: z.number().int().min(0),
  questions: z.array(z.any()).optional(),
  answers: z.record(z.string(), z.number()).optional(),
});

export async function GET(req: NextRequest) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const attempts = await prisma.mockTestAttempt.findMany({
      where: { userId: user.userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: {
        id: true,
        topic: true,
        difficulty: true,
        totalQuestions: true,
        correctCount: true,
        scorePercent: true,
        elapsedSeconds: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ attempts });
  } catch (error) {
    console.error('Mock test history GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = saveAttemptSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid mock test attempt data' }, { status: 400 });
    }

    const attempt = await prisma.mockTestAttempt.create({
      data: {
        userId: user.userId,
        topic: parsed.data.topic,
        difficulty: parsed.data.difficulty,
        totalQuestions: parsed.data.totalQuestions,
        correctCount: parsed.data.correctCount,
        scorePercent: parsed.data.scorePercent,
        elapsedSeconds: parsed.data.elapsedSeconds,
        questions: parsed.data.questions || [],
        answers: parsed.data.answers || {},
      },
    });

    return NextResponse.json({ attempt }, { status: 201 });
  } catch (error) {
    console.error('Mock test history POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
