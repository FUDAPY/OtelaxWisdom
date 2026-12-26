const config = require('../config/env');

class EmbeddingService {
  constructor() {
    this._warnedUnavailable = false;
    this._unavailableUntil = 0;
  }

  /**
   * Genera vector numérico a partir de texto usando Ollama u OpenAI.
   * Si embeddingProvider es 'none' o el servicio no responde, retorna null
   * para permitir operación híbrida FTS + trigramas sin bloquear la ingesta.
   * @param {string} text
   * @returns {Promise<number[]|null>}
   */
  async generateEmbedding(text) {
    const cleanText = String(text || '').replace(/\n+/g, ' ').trim();
    if (!cleanText) return null;

    if (Date.now() < this._unavailableUntil) {
      return null;
    }

    const provider = (config.ai.embeddingProvider || config.ai.provider || 'none').toLowerCase();
    if (provider === 'none' || provider === 'freellmapi' || provider === 'disabled') {
      return null;
    }

    try {
      if (provider === 'openai' && config.ai.openaiApiKey) {
        return await this.generateOpenAIEmbedding(cleanText);
      }
      if (provider === 'ollama' && config.ai.ollamaBaseUrl) {
        return await this.generateOllamaEmbedding(cleanText);
      }
      return null;
    } catch (err) {
      this._unavailableUntil = Date.now() + 5 * 60 * 1000;
      if (!this._warnedUnavailable) {
        console.warn(`[EmbeddingService] Proveedor (${provider}) no disponible; usando búsqueda híbrida FTS + trigramas: ${err.message}`);
        this._warnedUnavailable = true;
      }
      return null;
    }
  }

  async generateOllamaEmbedding(prompt) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(`${config.ai.ollamaBaseUrl}/api/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.ai.embeddingModel,
          prompt
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      return Array.isArray(data.embedding) ? data.embedding : null;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async generateOpenAIEmbedding(input) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.ai.openaiApiKey}`
        },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          input
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      return Array.isArray(data.data?.[0]?.embedding) ? data.data[0].embedding : null;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

module.exports = new EmbeddingService();
