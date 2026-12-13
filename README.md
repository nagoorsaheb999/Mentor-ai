# Mentor AI - AI Mock Interview & Technical Mock Test Platform

A full-stack AI-powered interview preparation platform where candidates practice real-time voice interviews with Alex (powered by Google Gemini) and take 20-question technical MCQ mock tests—all with live transcripts, pause/resume support, and instant AI feedback reports.

## Features
- **Custom JWT Authentication**: Email/password sign up and login with candidate profile details (Job Role, Experience Level).
- **Real-Time Gemini Voice Interviews (No Vapi)**: Powered by `gemini-2.5-flash` streaming SSE responses and a consistent male voice for Alex, with `250ms` echo-guard and `5s` listening patience.
- **Live Word-by-Word Transcripts**: Real-time interim and final transcription for the candidate alongside word-by-word synced captions as Alex speaks, persisted to MongoDB.
- **Student Coaching & Pause/Resume**:
  - **Need a Hint** button when you get stuck, plus role/track-specific tips.
  - **Pause & Resume** anytime (or resume an incomplete session from where you left off, with Alex welcoming you back).
  - **Graceful Goodbye**: Say *"bye"* or *"wrap up"* to let Alex close naturally and generate your report.
- **20-Question Technical Mock Tests**: Dedicated **Mock Test** section in the sidebar generating 20 MCQs per topic (DSA, JavaScript/React, Python/Backend, SQL & Databases, System Design, OS/Networking, or custom topics) across Beginner, Intermediate, and Advanced levels with detailed answer explanations.
- **Instant Feedback Reports**: Multi-skill scoring (Communication, Technical, Problem Solving, Confidence), strengths, weaknesses, recommendations, and question-by-question breakdown.
- **Dashboard & History**: Unified dashboard tracking completed voice interviews, 20-MCQ mock test attempts, skill readiness bars, and best scores.
- **Responsive UI**: Cream light & dark themes with full mobile support.

## Tech Stack
- **Frontend & Backend**: Next.js 16 (App Router, API Routes)
- **Database**: MongoDB (via Prisma ORM)
- **AI Engine**: Google Gemini API (`gemini-2.5-flash` for streaming chat, transcription fallback, feedback generation, and 20-MCQ generation)
- **Browser Voice & Audio**: Web Speech API (`SpeechRecognition` & `SpeechSynthesis` with locked male voice) + `MediaRecorder` / `AudioContext` fallback
- **Styling**: Custom CSS Design System (Light/Dark Themes)

## Local Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Set up environment variables
Create a `.env` file in the root directory:
```env
# Database
DATABASE_URL="mongodb+srv://<username>:<password>@<cluster>.mongodb.net/mentor?retryWrites=true&w=majority"

# JWT Secret for Auth
JWT_SECRET="your_super_secret_jwt_key"

# App URL
NEXT_PUBLIC_APP_URL="http://localhost:3000"

# Google Gemini API Key (server-side only)
GEMINI_API_KEY="your_gemini_api_key"
```

### 3. Initialize the database
```bash
npx prisma generate
npx prisma db push
```

### 4. Run the development server
```bash
npm run dev
```

The app will be available at `http://localhost:3000`.

## Key Routes
- `/` — Landing page
- `/dashboard` — Unified dashboard for Voice Interviews and Mock Test attempts
- `/interview` & `/interview/[sessionId]` — Live Gemini voice interview room with real-time transcripts and Pause/Resume
- `/mock-test` — 20-question technical MCQ mock test generator, quiz runner, and answer review
- `/history` & `/reports` & `/report/[sessionId]` — Session history and detailed AI feedback reports
- `/api/gemini/chat`, `/api/gemini/transcribe`, `/api/gemini/feedback`, `/api/gemini/mock-test` — Server-side Gemini endpoints
