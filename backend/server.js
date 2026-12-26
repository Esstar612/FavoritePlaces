import dotenv from 'dotenv';
import admin from 'firebase-admin';

dotenv.config();

if (!process.env.GOOGLE_CLOUD_PROJECT) {
  console.error('❌ GOOGLE_CLOUD_PROJECT is not set');
  process.exit(1);
}

admin.initializeApp();

console.log('✅ Firebase Admin initialized');

// The routes call admin.firestore() at import, so the app loads only after initializeApp().
const { default: app } = await import('./app.js');
const PORT = process.env.PORT || 8080;

app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════════╗
║                                                               ║
║   🚀 Favorite Places Backend Server                          ║
║                                                               ║
║   Status:  ✅ Running                                        ║
║   Port:    ${PORT}                                             ║
║   Env:     ${process.env.NODE_ENV || 'development'}                                  ║
║   Time:    ${new Date().toISOString()}               ║
║                                                               ║
╚═══════════════════════════════════════════════════════════════╝
  `);
});

process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully...');
  process.exit(0);
});
