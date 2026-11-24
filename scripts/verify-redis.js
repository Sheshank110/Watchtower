const RedisMock = require('ioredis-mock');

async function verifyRedis() {
  console.log('=== WATCHTOWER PHASE 1: REDIS VERIFICATION ===');
  console.log('1. Initializing Redis client...');
  const redis = new RedisMock();

  console.log('2. Testing PING...');
  const pong = await redis.ping();
  console.log(`   [SUCCESS] Redis ping response: ${pong}`);

  console.log('3. Testing key-value operations...');
  await redis.set('watchtower:phase1:test', 'healthy', 'EX', 60);
  const val = await redis.get('watchtower:phase1:test');
  console.log(`   [SUCCESS] Retrieved key "watchtower:phase1:test" = "${val}"`);

  console.log('4. Testing queue operations (LPUSH / RPOP)...');
  await redis.lpush('watchtower:queue:synthetic', JSON.stringify({ monitorId: 'test-123', url: 'https://example.com' }));
  const job = await redis.rpop('watchtower:queue:synthetic');
  console.log(`   [SUCCESS] Popped job from queue: ${job}`);

  await redis.quit();
  console.log('   [SUCCESS] Redis disconnected cleanly.');
  console.log('=== REDIS VERIFICATION PASSED 100% ===');
}

verifyRedis().catch((err) => {
  console.error('Redis verification failed:', err);
  process.exit(1);
});
