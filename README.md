# Self Monitoring Sheet

Android APK and Web Application for sales self-monitoring.

## Project principles
- Compact UI on every screen; default font size 8, adjustable from 4 to 36.
- Smart Office-inspired consistent colors.
- Responsive layout with horizontal/vertical scrolling and touch zoom support.
- Download menu: Excel File / PDF File. Export menu: Download Excel File.
- Dynamic, unlimited Zone → Region → ASM Area → SO hierarchy.
- Working Day / Off Day is explicitly selected; zero sales never implies Off Day.
- One shared application and business-logic layer for web and Android.

## Stack
- React + TypeScript + Vite
- Capacitor for Android packaging
- Supabase (PostgreSQL, Auth, Row Level Security) for backend

## Development status
- Step 1 architecture approved in conversation, with subsequent UI and unlimited hierarchy requirements.
- Step 2 implementation starts with application scaffold.
- Excel formula audit and calculation engine must be verified against the supplied workbook before production calculations are enabled.
- No production APK or live web deployment is claimed until built and tested.

## Local development
```bash
npm install
npm run dev
npm run build
```

## Environment
Copy `.env.example` to `.env.local` and configure Supabase only when backend integration begins. Never commit secrets.
