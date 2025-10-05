const BASELINE_API = 'https://api.webstatus.dev/v1/features';
const CACHE_KEY_PREFIX = 'baseline_features_cache_';

// Storage abstraction class
class Storage {
  #isExtension =
    typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  async get(key) {
    if (!this.#isExtension) return localStorage.getItem(key);

    try {
      const result = await chrome.storage.local.get([key]);
      return result[key] ?? null;
    } catch (error) {
      console.warn(
        'Chrome storage failed, falling back to localStorage:',
        error
      );
      return localStorage.getItem(key);
    }
  }

  async set(key, value) {
    if (!this.#isExtension) {
      localStorage.setItem(key, value);
      return;
    }

    try {
      await chrome.storage.local.set({ [key]: value });
    } catch (error) {
      console.warn(
        'Chrome storage failed, falling back to localStorage:',
        error
      );
      localStorage.setItem(key, value);
    }
  }

  async remove(key) {
    if (!this.#isExtension) {
      localStorage.removeItem(key);
      return;
    }

    try {
      await chrome.storage.local.remove([key]);
    } catch (error) {
      console.warn(
        'Chrome storage failed, falling back to localStorage:',
        error
      );
      localStorage.removeItem(key);
    }
  }
}

// Initialize storage instance
const storage = new Storage();

// Get current year date range
const currentYear = new Date().getFullYear();
const dateRange = `${currentYear}-01-01..${currentYear + 1}-01-01`;

// API queries for different categories
const QUERIES = {
  css: `baseline_status:newly AND baseline_date:${dateRange} AND group:css`,
  html: `baseline_status:newly AND baseline_date:${dateRange} AND (group:dom OR group:html)`,
  javascript: `baseline_status:newly AND baseline_date:${dateRange} AND group:javascript`,
};

const CATEGORY_CONFIG = {
  css: { id: 'cssFeatures', title: 'CSS Features' },
  html: { id: 'htmlFeatures', title: 'HTML/DOM Features' },
  javascript: { id: 'jsFeatures', title: 'JavaScript Features' },
};

// Initialize the dashboard
async function initDashboard() {
  Object.keys(CATEGORY_CONFIG).forEach((category) => {
    renderCategory(category).catch((error) => {
      console.error(`Unhandled error rendering ${category}:`, error);
    });
  });

  setupSearch();
}

// Render features and stats for a specific category
async function renderCategory(category) {
  const config = CATEGORY_CONFIG[category];
  if (!config) return;

  const container = document.getElementById(config.id);
  if (!container) {
    console.error(`Container ${config.id} not found`);
    return;
  }

  const cacheKey = `${CACHE_KEY_PREFIX}${category}`;
  const today = new Date().toDateString();

  try {
    let features = [];
    let cachedData;

    const cached = await storage.get(cacheKey);
    if (cached) {
      try {
        cachedData = JSON.parse(cached);
        if (cachedData.cacheDate === today && Array.isArray(cachedData.data)) {
          features = cachedData.data;
        }
      } catch (parseError) {
        console.warn(`Failed to parse cache for ${category}:`, parseError);
      }
    }

    if (!features.length) {
      let fetchedFeatures = [];
      let nextPageToken = null;

      do {
        let url = `${BASELINE_API}?page_size=50&q=${encodeURIComponent(
          QUERIES[category]
        )}`;
        if (nextPageToken) {
          url += `&page_token=${encodeURIComponent(nextPageToken)}`;
        }

        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(
            `Failed to fetch ${category} features: ${response.status}`
          );
        }

        const data = await response.json();
        if (data?.data?.length) {
          fetchedFeatures = fetchedFeatures.concat(data.data);
        }

        nextPageToken = data?.metadata?.next_page_token || null;
      } while (nextPageToken);

      features = fetchedFeatures;
      await storage.set(
        cacheKey,
        JSON.stringify({
          data: features,
          cacheDate: today,
        })
      );
    }

    renderCategoryFeatures(category, features);
    renderCategoryStat(category, features.length);
  } catch (error) {
    console.error(`Error rendering ${category} features:`, error);
    container.innerHTML = `
            <h2>${config.title}</h2>
            <p style="color: #e74c3c;">Failed to load ${category} features.</p>
        `;
    renderCategoryStat(category, '--');
  }
}

// Render features for a specific category
function renderCategoryFeatures(category, features) {
  const config = CATEGORY_CONFIG[category];
  if (!config) {
    return;
  }

  const container = document.getElementById(config.id);
  if (!container) {
    console.error(`Container ${config.id} not found`);
    return;
  }

  if (!features?.length) {
    container.innerHTML = `
            <h2>${config.title}</h2>
            <p>No newly available ${category} features found in ${currentYear}.</p>
        `;
    return;
  }

  const sortedFeatures = [...features].sort(
    (a, b) =>
      new Date(b.baseline?.low_date || 0) - new Date(a.baseline?.low_date || 0)
  );

  container.innerHTML = `
            <h2>${config.title} (${features.length})</h2>
            <div class="features-grid">
                ${sortedFeatures
                  .map((feature) => createFeatureCard(feature))
                  .join('')}
            </div>
        `;
}

// Helper function to escape HTML
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Create feature card HTML
function createFeatureCard(feature) {
  const links = feature.spec?.links ?? [];
  const linksHtml = links.length
    ? `<div class="feature-link">${links
        .map(
          (linkObj) =>
            `<a href="${linkObj.link}" target="_blank" rel="noopener noreferrer">View Specification →</a>`
        )
        .join('<br>')}</div>`
    : '';

  const featureName = escapeHtml(feature.name || 'Unknown Feature');

  return `
    <div class="feature-item">
      <h3>${featureName}</h3>
      <div>
        <span class="baseline-badge newly">Newly Available</span>
        ${
          feature.baseline?.low_date
            ? `<small>Since: ${new Date(
                feature.baseline.low_date
              ).toLocaleDateString()}</small>`
            : ''
        }
      </div>
      ${linksHtml}
    </div>
  `;
}

// Render category statistic
function renderCategoryStat(category, value) {
  const statIds = {
    css: 'cssCount',
    html: 'htmlCount',
    javascript: 'jsCount',
  };

  const element = document.getElementById(statIds[category]);
  if (!element) return;

  element.textContent = value ?? '--';
}

// Setup search functionality
function setupSearch() {
  const searchInput = document.getElementById('featureSearch');
  const searchBtn = document.getElementById('searchBtn');
  if (!searchInput || !searchBtn) return;

  const performSearch = () => {
    const query = searchInput.value.trim();
    if (!query) return;

    window.open(
      `https://webstatus.dev/?q=${encodeURIComponent(query)}`,
      '_blank'
    );
  };

  searchBtn.addEventListener('click', performSearch);
  searchInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') performSearch();
  });
}

document.addEventListener('DOMContentLoaded', initDashboard);
