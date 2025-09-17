// Enhanced NASA API Integration Strategy
// Comprehensive API service for Mars rover data with advanced caching and error handling

const NASA_BASE_URL = 'https://api.nasa.gov/mars-photos/api/v1';
const NASA_API_KEY = process.env.REACT_APP_NASA_API_KEY || process.env.NASA_API_KEY || 'DEMO_KEY';

// Multi-layer caching system
class APICache {
  constructor() {
    this.cache = new Map();
    this.CACHE_DURATION = 5 * 60 * 1000; // 5 minutes
    this.LONG_CACHE_DURATION = 60 * 60 * 1000; // 1 hour for static data
  }

  set(key, data, isStatic = false) {
    const duration = isStatic ? this.LONG_CACHE_DURATION : this.CACHE_DURATION;
    this.cache.set(key, {
      data,
      timestamp: Date.now(),
      expires: Date.now() + duration
    });
  }

  get(key) {
    const cached = this.cache.get(key);
    if (!cached) return null;
    if (Date.now() > cached.expires) {
      this.cache.delete(key);
      return null;
    }
    return cached.data;
  }

  clear() {
    this.cache.clear();
  }
}

// Global cache instance
const apiCache = new APICache();

// Rate limiting and retry logic
class APIRateLimit {
  constructor() {
    this.requests = [];
    this.MAX_REQUESTS_PER_HOUR = 1000; // NASA API limit
    this.RETRY_ATTEMPTS = 3;
    this.RETRY_DELAY = 1000;
  }

  canMakeRequest() {
    const oneHourAgo = Date.now() - (60 * 60 * 1000);
    this.requests = this.requests.filter(time => time > oneHourAgo);
    return this.requests.length < this.MAX_REQUESTS_PER_HOUR;
  }

  recordRequest() {
    this.requests.push(Date.now());
  }

  async sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

const rateLimiter = new APIRateLimit();

// Enhanced NASA API service with comprehensive error handling
class NASAApiService {
  constructor() {
    this.baseUrl = NASA_BASE_URL;
    this.apiKey = NASA_API_KEY;
  }

  // Generic API request handler with retry logic
  async makeRequest(url, retries = 3) {
    if (!rateLimiter.canMakeRequest()) {
      throw new Error('API rate limit exceeded. Please try again later.');
    }

    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        rateLimiter.recordRequest();
        const response = await fetch(url);
        
        if (!response.ok) {
          if (response.status === 429) {
            throw new Error('Rate limit exceeded');
          }
          throw new Error(`API request failed: ${response.status} ${response.statusText}`);
        }

        const data = await response.json();
        return data;
      } catch (error) {
        console.warn(`API request attempt ${attempt} failed:`, error.message);
        
        if (attempt < retries) {
          await rateLimiter.sleep(rateLimiter.RETRY_DELAY * attempt);
        } else {
          throw error;
        }
      }
    }
  }

  // Get rover manifest data
  async getRoverManifest(rover = 'perseverance') {
    const cacheKey = `manifest_${rover}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const url = `${this.baseUrl}/manifests/${rover}?api_key=${this.apiKey}`;
    const data = await this.makeRequest(url);
    
    // Cache manifest data for longer (it changes infrequently)
    apiCache.set(cacheKey, data, true);
    return data;
  }

  // Get photos for specific sol
  async getPhotosForSol(rover, sol, camera = null) {
    const cacheKey = `photos_${rover}_${sol}_${camera || 'all'}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    let url = `${this.baseUrl}/rovers/${rover}/photos?sol=${sol}&api_key=${this.apiKey}`;
    if (camera) {
      url += `&camera=${camera}`;
    }

    const data = await this.makeRequest(url);
    apiCache.set(cacheKey, data);
    return data;
  }

  // Get photos for specific Earth date
  async getPhotosForDate(rover, earthDate, camera = null) {
    const cacheKey = `photos_date_${rover}_${earthDate}_${camera || 'all'}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    let url = `${this.baseUrl}/rovers/${rover}/photos?earth_date=${earthDate}&api_key=${this.apiKey}`;
    if (camera) {
      url += `&camera=${camera}`;
    }

    const data = await this.makeRequest(url);
    apiCache.set(cacheKey, data);
    return data;
  }

  // Get latest photos
  async getLatestPhotos(rover) {
    const cacheKey = `latest_${rover}`;
    const cached = apiCache.get(cacheKey);
    if (cached) return cached;

    const url = `${this.baseUrl}/rovers/${rover}/latest_photos?api_key=${this.apiKey}`;
    const data = await this.makeRequest(url);
    apiCache.set(cacheKey, data);
    return data;
  }

  // Batch request for multiple sols
  async getPhotosForSolRange(rover, startSol, endSol, maxPhotosPerSol = 10) {
    const promises = [];
    for (let sol = startSol; sol <= endSol; sol++) {
      promises.push(
        this.getPhotosForSol(rover, sol)
          .then(data => ({ sol, photos: data.photos.slice(0, maxPhotosPerSol) }))
          .catch(error => ({ sol, error: error.message, photos: [] }))
      );
    }

    const results = await Promise.all(promises);
    return results;
  }

  // Clear cache (useful for debugging or forced refresh)
  clearCache() {
    apiCache.clear();
  }

  // Get API status and usage info
  getApiStatus() {
    const oneHourAgo = Date.now() - (60 * 60 * 1000);
    const recentRequests = rateLimiter.requests.filter(time => time > oneHourAgo).length;
    
    return {
      cacheSize: apiCache.cache.size,
      recentRequests,
      remainingRequests: rateLimiter.MAX_REQUESTS_PER_HOUR - recentRequests,
      canMakeRequest: rateLimiter.canMakeRequest(),
      apiKey: this.apiKey.substring(0, 8) + '...' // Masked API key
    };
  }
}

export default NASAApiService;