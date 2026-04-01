# CLAUDE.md — VisioSense AI

## Project Overview

VisioSense AI is a React Native (Expo) accessibility app for blind/visually impaired users. It provides real-time navigation guidance through camera-based obstacle detection, spatial audio captioning, and GPS-based saved path navigation — all communicated via TTS.

## Architecture

```
frontend/          — Expo React Native app (TypeScript)
├── app/(tabs)/    — Tab screens: VisioSight (camera), VisioVoice (audio), VisioPath (paths)
├── app/           — Standalone screens: navigate.tsx (active navigation)
├── services/      — Core logic: path-storage, location-service, navigation-engine
├── components/    — Shared UI (accessible-text, icon-symbol, haptic-tab)
├── context/       — React contexts (accessibility-settings)
├── config.ts      — Backend URL configuration
└── constants/     — Theme colors, fonts

backend/           — Python FastAPI server
├── camera_tts.py  — YOLO detection + Gemini TTS guidance + navigation-aware endpoint
└── audio_processing.py — Speaker separation + spatial audio
```

## Key Endpoints

| Endpoint             | Purpose                                              |
|----------------------|------------------------------------------------------|
| `POST /detect/`     | Camera frame → YOLO detection → Gemini navigation TTS |
| `POST /detect-navigate/` | Same as /detect/ but with GPS heading context for obstacle avoidance during path navigation |
| `POST /process-audio/`   | Audio → speaker separation → spatial captioning   |

## Running the Project

### Backend
```bash
cd backend
pip install fastapi ultralytics opencv-python httpx python-dotenv uvicorn librosa
# Set GEMINI_API_KEY in .env
uvicorn camera_tts:app --host 0.0.0.0 --port 8001
```

### Frontend
```bash
cd frontend
npm install
npx expo start
# Update BACKEND_BASE in config.ts to your backend IP
```

## Important Conventions

- **Navigation, not detection**: TTS output should give actionable movement instructions ("Step left to avoid chair"), never just labels ("Chair ahead")
- **Units**: Use feet and steps in user-facing output, not meters
- **Accessibility first**: All screens use `AccessibleText` component for font scaling + high contrast support
- **Styling**: Dark theme (#010314 background), consistent with existing gradient cards, 20px border radius, rgba borders
- **Tab naming**: VisioSight (camera), VisioVoice (audio), VisioPath (paths)

## Git

- Commits are authored as `Aasrith-R <aasrith.rp@gmail.com>`
- Write clear commit messages explaining the "why"
- Push to feature branches, not main

## Dependencies to Know

- `expo-camera` — camera access
- `expo-speech` — TTS output
- `expo-location` — GPS tracking
- `expo-av` — audio recording
- `@react-native-async-storage/async-storage` — persistent path storage
- `expo-linear-gradient` — UI gradients
- YOLO v8n — object detection (backend)
- Google Gemini 2.5 Flash — natural language instruction generation (backend)
