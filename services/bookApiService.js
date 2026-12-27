const db = require('../config/database');
const { toBengaliNumber } = require('../middleware/banglaDate');

const API_BASE_URL = (process.env.PAYASTI_PROKASHON_API_URL || 'https://payastiprokashon.com.bd/api/v1').replace(/\/+$/, '');
const API_KEY = process.env.PAYASTI_PROKASHON_API_KEY || 'pk_live_2b7c6a7d46200f0421cc95c1b08d346f930d5983';
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const REQUEST_TIMEOUT_MS = 6000; // 6 seconds

let booksCache = {
  items: null,
  meta: null,
  fetchedAt: 0,
  lastError: null
};

const singleBookCache = new Map();

/**
 * Normalize a book object from Payasti Prokashon API to match Payasti views/schemas.
 */
function normalizeApiBook(b) {
  if (!b) return null;
  const authorName = (b.author && b.author.name) ? b.author.name : (b.author_name || '');
  const hasDiscount = b.discount_price && b.price && Number(b.discount_price) < Number(b.price);
  const effectiveNum = b.effective_price || b.discount_price || b.price || 0;

  const priceBn = b.price_bn || (effectiveNum ? `৳ ${toBengaliNumber(effectiveNum)}` : '');
  const regularBn = hasDiscount ? (b.regular_price_bn || `৳ ${toBengaliNumber(b.price)}`) : '';

  return {
    id: b.id,
    title: b.title || '',
    slug: b.slug || String(b.id),
    author_name: authorName,
    author_slug: (b.author && b.author.slug) ? b.author.slug : '',
    publisher_name: (b.publisher && b.publisher.name) ? b.publisher.name : 'পয়স্তি প্রকাশন',
    cover_image: b.cover_image || '',
    regular_price: regularBn,
    discounted_price: priceBn,
    effective_price: effectiveNum,
    discount_percent: b.discount_percent || 0,
    order_url: b.order_url || (b.id ? `https://payastiprokashon.com.bd/order-now/${b.id}?utm_source=Payasti%20Magazine` : ''),
    book_url: b.book_url || '',
    description: (b.description && b.description !== 'কোনো বিবরণ নেই।') ? b.description : '',
    isbn: b.isbn || null,
    pages: b.pages || null,
    language: b.language || 'বাংলা',
    in_stock: b.in_stock !== undefined ? Boolean(b.in_stock) : true,
    stock_quantity: b.stock_quantity !== undefined ? b.stock_quantity : null,
    featured: Boolean(b.featured),
    categories: Array.isArray(b.categories) ? b.categories : [],
    reviews: b.reviews || null,
    created_at: b.created_at || null,
    source: 'api'
  };
}

/**
 * Perform HTTP GET request to Payasti Prokashon API with timeout & X-API-Key header.
 */
async function fetchFromApi(endpointPath) {
  const url = `${API_BASE_URL}${endpointPath}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'X-API-Key': API_KEY,
        'Accept': 'application/json'
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`API responded with HTTP ${response.status}`);
    }

    const data = await response.json();
    if (!data || data.success === false) {
      throw new Error(data && data.message ? data.message : 'API returned success=false');
    }

    return data;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch all books from Payasti Prokashon API (with 15-min in-memory cache + DB fallback).
 */
async function getBooks({ limit = 50, type = 'all', forceRefresh = false } = {}) {
  const now = Date.now();
  const isCacheValid = Array.isArray(booksCache.items) && (now - booksCache.fetchedAt < CACHE_TTL_MS);

  if (isCacheValid && !forceRefresh && type === 'all') {
    return {
      books: booksCache.items.slice(0, limit),
      meta: booksCache.meta,
      source: 'api-cache',
      fetchedAt: booksCache.fetchedAt,
      error: null
    };
  }

  try {
    const fetchLimit = type === 'all' ? 50 : Math.min(Math.max(limit, 1), 50);
    const data = await fetchFromApi(`/books?type=${encodeURIComponent(type)}&limit=${fetchLimit}&utm_source=Payasti%20Magazine`);
    const normalized = Array.isArray(data.books) ? data.books.map(normalizeApiBook).filter(Boolean) : [];

    if (type === 'all') {
      booksCache = {
        items: normalized,
        meta: data.meta || { total: normalized.length },
        fetchedAt: now,
        lastError: null
      };
    }

    return {
      books: normalized.slice(0, limit),
      meta: data.meta || { total: normalized.length },
      source: 'api-live',
      fetchedAt: now,
      error: null
    };
  } catch (err) {
    console.error('Payasti Prokashon API error (getBooks):', err.message);
    booksCache.lastError = err.message;

    // 1. Fallback to stale cache if available
    if (Array.isArray(booksCache.items) && booksCache.items.length > 0) {
      return {
        books: booksCache.items.slice(0, limit),
        meta: booksCache.meta,
        source: 'api-stale-cache',
        fetchedAt: booksCache.fetchedAt,
        error: err.message
      };
    }

    // 2. Fallback to local database books table
    try {
      const dbBooks = await db.prepare('SELECT * FROM books ORDER BY id DESC LIMIT ?').all(limit);
      return {
        books: dbBooks.map(b => ({ ...b, source: 'db-fallback' })),
        meta: { total: dbBooks.length },
        source: 'db-fallback',
        fetchedAt: 0,
        error: err.message
      };
    } catch (dbErr) {
      return {
        books: [],
        meta: { total: 0 },
        source: 'empty',
        fetchedAt: 0,
        error: err.message
      };
    }
  }
}

/**
 * Fetch a single book by slug or ID from API (with cache + DB fallback).
 */
async function getBookBySlugOrId(slugOrId) {
  if (!slugOrId) return null;
  const key = String(slugOrId);
  const now = Date.now();
  const cached = singleBookCache.get(key);

  if (cached && (now - cached.fetchedAt < CACHE_TTL_MS)) {
    return cached.book;
  }

  try {
    const data = await fetchFromApi(`/books/${encodeURIComponent(key)}?utm_source=Payasti%20Magazine`);
    if (data && data.book) {
      const normalized = normalizeApiBook(data.book);
      singleBookCache.set(key, { book: normalized, fetchedAt: now });
      return normalized;
    }
  } catch (err) {
    console.error(`Payasti Prokashon API error (getBookBySlugOrId: ${key}):`, err.message);
  }

  // Fallback to cached list
  if (Array.isArray(booksCache.items)) {
    const found = booksCache.items.find(b => b.slug === key || String(b.id) === key);
    if (found) return found;
  }

  // Fallback to local DB
  try {
    const dbBook = await db.prepare('SELECT * FROM books WHERE slug = ? OR id = ?').get(key, key);
    if (dbBook) return { ...dbBook, source: 'db-fallback' };
  } catch (e) {}

  return null;
}

/**
 * Search books using cached API list.
 */
async function searchBooks(query, limit = 3) {
  const q = (query || '').toLowerCase().trim();
  if (!q) return [];

  const { books } = await getBooks({ limit: 50 });
  return books
    .filter(b =>
      (b.title && b.title.toLowerCase().includes(q)) ||
      (b.author_name && b.author_name.toLowerCase().includes(q))
    )
    .slice(0, limit);
}

/**
 * Clear in-memory caches so next call fetches fresh data from API.
 */
function clearCache() {
  booksCache.fetchedAt = 0;
  singleBookCache.clear();
}

function getApiConfigInfo() {
  return {
    baseUrl: API_BASE_URL,
    maskedKey: API_KEY ? `${API_KEY.slice(0, 12)}...${API_KEY.slice(-6)}` : '',
    cacheTtlMinutes: Math.round(CACHE_TTL_MS / 60000),
    fetchedAt: booksCache.fetchedAt,
    lastError: booksCache.lastError
  };
}

module.exports = {
  getBooks,
  getBookBySlugOrId,
  searchBooks,
  clearCache,
  getApiConfigInfo
};
