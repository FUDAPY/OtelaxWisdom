const config = require('../config/env');

class FreeLlmService {
  /**
   * Verifica la conectividad con FreeLLMAPI consultando /models con timeout de 3 segundos
   * @returns {Promise<Object>}
   */
  async checkHealth() {
    const startTime = Date.now();
    const targetUrl = `${config.ai.freellmBaseUrl}/models`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      const headers = {
        'Accept': 'application/json'
      };
      if (config.ai.freellmApiKey) {
        headers['Authorization'] = `Bearer ${config.ai.freellmApiKey}`;
      }

      const response = await fetch(targetUrl, {
        method: 'GET',
        headers,
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      const latencyMs = Date.now() - startTime;

      if (!response.ok) {
        return {
          status: 'error',
          available: false,
          provider: 'freellmapi',
          url: config.ai.freellmBaseUrl,
          statusCode: response.status,
          latencyMs,
          message: `FreeLLMAPI respondió con código HTTP ${response.status}`
        };
      }

      let modelsData = null;
      try {
        modelsData = await response.json();
      } catch {
        modelsData = {};
      }

      return {
        status: 'connected',
        available: true,
        provider: 'freellmapi',
        url: config.ai.freellmBaseUrl,
        activeModel: config.ai.freellmModel,
        latencyMs,
        modelsCount: Array.isArray(modelsData?.data) ? modelsData.data.length : 0,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      const latencyMs = Date.now() - startTime;
      const isTimeout = error.name === 'AbortError';

      return {
        status: 'disconnected',
        available: false,
        provider: 'freellmapi',
        url: config.ai.freellmBaseUrl,
        latencyMs,
        message: isTimeout 
          ? 'Tiempo de espera agotado (3s) conectando a FreeLLMAPI' 
          : `Fallo de conexión con FreeLLMAPI: ${error.message}`
      };
    }
  }

  /**
   * Ejecuta una consulta conversacional estándar OpenAI (/v1/chat/completions)
   * Soportando model: 'auto' y 'auto:fast' para proveedores gratuitos integrados
   * @param {Object} params
   * @param {Array<{role: string, content: string}>} params.messages
   * @param {string} [params.model]
   * @param {number} [params.temperature=0.3]
   * @param {number} [params.maxTokens=1500]
   * @returns {Promise<{content: string, model: string, usage?: Object}>}
   */
  async chatCompletion({
    messages,
    model = config.ai.freellmModel || 'auto',
    temperature = 0.3,
    maxTokens = 1500,
    timeoutMs = 20000
  }) {
    const targetUrl = `${config.ai.freellmBaseUrl}/chat/completions`;

    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    };
    if (config.ai.freellmApiKey) {
      headers['Authorization'] = `Bearer ${config.ai.freellmApiKey}`;
    }

    const payload = {
      model: model || 'auto',
      messages,
      temperature,
      max_tokens: maxTokens
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Error en FreeLLMAPI chat/completions [${response.status}]: ${errorText}`);
      }

      const data = await response.json();
      const choice = data.choices?.[0];

      return {
        content: choice?.message?.content || '',
        model: data.model || model,
        usage: data.usage || null,
        raw: data
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

module.exports = new FreeLlmService();
