import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.ANDROID_BUILD === 'true' ? './' : '/Self-Monitoring-Sheet/',
  plugins: [react()],
  server: { host: '0.0.0.0' },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: 'index.html',
        preview: 'preview.html',
        dashboard: 'dashboard.html',
        workCalendar: 'work-calendar.html',
        targetAchievement: 'target-achievement.html',
        teamManagement: 'team-management.html',
        reports: 'reports.html',
        audit: 'audit.html',
        settings: 'settings.html',
        skuStock: 'sku-stock.html',
        dailySales: 'daily-sales.html'
      }
    }
  }
});
