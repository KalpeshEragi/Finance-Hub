// Runs before each test file: safe, fake config only.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-characters-long';
process.env.SETU_WEBHOOK_SECRET = 'test-webhook-secret';
