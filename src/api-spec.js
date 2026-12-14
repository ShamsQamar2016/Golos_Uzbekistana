/**
 * Ommaviy API tavsifi (OpenAPI 3.0) va Markdown hujjat — «API hujjatlari» sahifasidan yuklab olish uchun.
 * OpenAPI faylini Postman, Insomnia yoki Swagger'ga import qilish mumkin.
 */
const config = require('./config');

function openapi(base) {
  const err = (desc) => ({ description: desc, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });
  return {
    openapi: '3.0.3',
    info: {
      title: 'Golos Uzbekistana API',
      version: '1.0',
      description: "O'zbek va rus tilidagi AI ovozlar: matnni ovozga aylantirish. Kalit: Kabinet → API kalitlari (/api-keys).",
    },
    servers: [{ url: `${base}/api/v1` }],
    security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'Authorization: Bearer gu_xxxxxxxxxxxxxxxx' } },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'string', example: 'INSUFFICIENT_FUNDS' }, message: { type: 'string' } } },
        Voice: {
          type: 'object',
          properties: {
            id: { type: 'integer', example: 12 }, name: { type: 'string' }, description: { type: 'string' }, owner: { type: 'string', nullable: true },
            gender: { type: 'string', enum: ['male', 'female'] }, age_group: { type: 'string', enum: ['young', 'adult', 'senior'] },
            language: { type: 'string', enum: ['uz', 'ru', 'uz_ru'] }, category: { type: 'string', enum: ['regular', 'famous', 'retro'] },
            dialects: { type: 'array', items: { type: 'string' }, example: ['adabiy', 'toshkent'] },
            price_per_1000_chars_usd: { type: 'number' }, sample_url: { type: 'string' },
          },
        },
        TtsRequest: {
          type: 'object',
          required: ['text'],
          properties: {
            voice_id: { oneOf: [{ type: 'integer' }, { type: 'string', enum: ['auto'] }], description: "Ovoz id yoki «auto» (filtrlar bo'yicha avtomatik tanlash)", example: 12 },
            text: { type: 'string', maxLength: config.AI_MAX_CHARS, example: 'Assalomu alaykum!' },
            speed: { type: 'string', enum: ['slow', 'normal', 'fast'], default: 'normal' },
            mood: { type: 'string', enum: ['calm', 'normal', 'lively', 'comic'], default: 'lively' },
            effect: { type: 'string', enum: ['cartoon', 'giant', 'robot', 'radio'], nullable: true, description: "Ovoz effekti (egasi ruxsat bergan ovozlarda)" },
            gender: { type: 'string', enum: ['male', 'female'], description: 'voice_id = auto bo\'lganda' },
            language: { type: 'string', enum: ['uz', 'ru'], description: 'voice_id = auto bo\'lganda' },
            age_group: { type: 'string', enum: ['young', 'adult', 'senior'], description: 'voice_id = auto bo\'lganda' },
            category: { type: 'string', enum: ['regular', 'famous', 'retro'], description: 'voice_id = auto bo\'lganda' },
            dialect: { type: 'string', enum: require('./dialect').DIALECTS, description: `Matn AI bilan shu shevaga o'giriladi; auto bo'lsa faqat shu shevadagi ovozlar tanlanadi. Kuniga ${config.DIALECT_API_PER_DAY} tagacha.`, example: 'toshkent' },
          },
        },
        TtsJob: {
          type: 'object',
          properties: {
            id: { type: 'integer', example: 345 }, status: { type: 'string', enum: ['processing', 'done', 'failed', 'review'] },
            voice_id: { type: 'integer' }, characters: { type: 'integer' }, cost_usd: { type: 'number' },
            speed: { type: 'string' }, mood: { type: 'string' }, effect: { type: 'string', nullable: true },
            audio_url: { type: 'string', nullable: true }, audio_url_wav: { type: 'string', nullable: true }, audio_url_phone: { type: 'string', nullable: true },
            dialect: { type: 'string', nullable: true }, text_used: { type: 'string', nullable: true, description: 'Shevaga o\'girilgan, aslida o\'qilgan matn' }, created_at: { type: 'string' },
          },
        },
      },
    },
    paths: {
      '/me': {
        get: {
          summary: 'Hisob va balans',
          responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, balance_usd: { type: 'number' } } } } } }, 401: err('Kalit noto\'g\'ri') },
        },
      },
      '/voices': {
        get: {
          summary: 'AI ovozlar ro\'yxati',
          parameters: [
            { name: 'language', in: 'query', schema: { type: 'string', enum: ['uz', 'ru'] } },
            { name: 'gender', in: 'query', schema: { type: 'string', enum: ['male', 'female'] } },
            { name: 'category', in: 'query', schema: { type: 'string', enum: ['regular', 'famous', 'retro'] } },
            { name: 'dialect', in: 'query', schema: { type: 'string', enum: require('./dialect').DIALECTS } },
          ],
          responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'object', properties: { voices: { type: 'array', items: { $ref: '#/components/schemas/Voice' } } } } } } } },
        },
      },
      '/tts': {
        post: {
          summary: 'Matnni ovozga aylantirish',
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TtsRequest' } } } },
          responses: {
            201: { description: 'Tayyor', content: { 'application/json': { schema: { $ref: '#/components/schemas/TtsJob' } } } },
            400: err('So\'rov noto\'g\'ri'), 401: err('Kalit noto\'g\'ri'), 402: err('Balans yetarli emas'),
            404: err('Ovoz topilmadi'), 429: err(`Daqiqasiga ${config.API_RATE_PER_MIN} tadan ko'p so'rov`), 502: err('Ovoz xizmatida xato — pul qaytarildi'),
          },
        },
      },
      '/tts/{id}': {
        get: {
          summary: 'Natija holati',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { 200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/TtsJob' } } } }, 404: err('Topilmadi') },
        },
      },
      '/tts/{id}/audio': {
        get: {
          summary: 'Audio fayl (MP3, WAV yoki telefon uchun 8 kHz WAV)',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
            { name: 'format', in: 'query', schema: { type: 'string', enum: ['mp3', 'wav', 'phone'], default: 'mp3' }, description: 'phone — 8 kHz, 16-bit, mono WAV (IVR, Asterisk)' },
          ],
          responses: { 200: { description: 'Audio', content: { 'audio/mpeg': {}, 'audio/wav': {} } }, 404: err('Topilmadi') },
        },
      },
    },
  };
}

module.exports = { openapi };
