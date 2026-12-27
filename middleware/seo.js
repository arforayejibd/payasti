const { SITE_NAME, TAGLINE, SITE_SUBTITLE, SITE_URL, DEFAULT_DESCRIPTION, OG_IMAGE } = require('../config/constants');
const { getCachedSettings } = require('../helpers/settingsHelper');

function normalizeCanonicalUrl(urlPath) {
  if (!urlPath || urlPath === '/') return `${SITE_URL}/`;
  try {
    const cleanPath = urlPath.startsWith('/') ? urlPath : `/${urlPath}`;
    return `${SITE_URL}${encodeURI(decodeURI(cleanPath))}`;
  } catch (e) {
    return `${SITE_URL}${urlPath.startsWith('/') ? urlPath : '/' + urlPath}`;
  }
}

function generateSeoMeta(options = {}) {
  const {
    title,
    description,
    image,
    url,
    type = 'website',
    author,
    publishedTime,
    modifiedTime,
    keywords = [],
    schema = null,
    exactTitle = null,
    googleSiteVerification = null
  } = options;

  const settings = getCachedSettings();

  const pageTitle = exactTitle || (title 
    ? `${title} | ${SITE_NAME} - ${TAGLINE}` 
    : `${SITE_NAME} - ${TAGLINE} | ${SITE_SUBTITLE}`);

  const metaDesc = (description || DEFAULT_DESCRIPTION)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .substring(0, 160);

  const canonicalUrl = normalizeCanonicalUrl(url);

  // Universal OG Image: Admin configured global OG image overrides/provides for every page and article
  const globalOgImage = (settings.og_image && settings.og_image.trim()) ? settings.og_image.trim() : null;
  let rawOgImage = globalOgImage || image || OG_IMAGE;
  let ogImage = rawOgImage;
  if (ogImage && !ogImage.startsWith('http://') && !ogImage.startsWith('https://')) {
    ogImage = `${SITE_URL}${ogImage.startsWith('/') ? '' : '/'}${ogImage}`;
  }

  const gVerification = googleSiteVerification || settings.google_site_verification || null;
  const bingVerification = settings.bing_site_verification || null;
  const gaId = settings.google_analytics_id || null;

  return {
    title: pageTitle,
    description: metaDesc,
    keywords: keywords,
    canonical: canonicalUrl,
    googleSiteVerification: gVerification,
    bingSiteVerification: bingVerification,
    googleAnalyticsId: gaId,
    og: {
      title: pageTitle,
      description: metaDesc,
      url: canonicalUrl,
      type: type,
      image: ogImage,
      site_name: `${SITE_NAME} - ${TAGLINE}`,
      locale: 'bn_BD'
    },
    twitter: {
      card: 'summary_large_image',
      title: pageTitle,
      description: metaDesc,
      image: ogImage
    },
    articleMeta: type === 'article' ? {
      author: author || 'পয়স্তি লেখক',
      publishedTime: publishedTime,
      modifiedTime: modifiedTime || publishedTime
    } : null,
    schemaJson: schema ? JSON.stringify(schema) : null
  };
}

// Generate Google Structured Data (JSON-LD)
function getArticleSchema(post, author, category) {
  const settings = getCachedSettings();
  const globalOgImage = (settings.og_image && settings.og_image.trim()) ? settings.og_image.trim() : null;
  let resolvedArticleImage = globalOgImage || post.featured_image || `${SITE_URL}/images/payasti-og-banner.png`;
  if (resolvedArticleImage && !resolvedArticleImage.startsWith('http://') && !resolvedArticleImage.startsWith('https://')) {
    resolvedArticleImage = `${SITE_URL}${resolvedArticleImage.startsWith('/') ? '' : '/'}${resolvedArticleImage}`;
  }

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    'mainEntityOfPage': {
      '@type': 'WebPage',
      '@id': normalizeCanonicalUrl(`/post/${post.slug}`)
    },
    'headline': post.title,
    'description': post.excerpt || post.title,
    'image': [resolvedArticleImage],
    'datePublished': post.published_at || post.created_at,
    'dateModified': post.updated_at || post.published_at || post.created_at,
    'inLanguage': 'bn-BD',
    'author': {
      '@type': 'Person',
      'name': author ? (author.display_name || author.username) : 'পয়স্তি লেখক',
      'url': author ? normalizeCanonicalUrl(`/author/${author.slug || author.nicename || author.username || ''}`) : SITE_URL
    },
    'publisher': {
      '@type': 'Organization',
      'name': `${SITE_NAME} - ${TAGLINE}`,
      'url': SITE_URL,
      'logo': {
        '@type': 'ImageObject',
        'url': `${SITE_URL}/images/payasti-logo.png`
      }
    },
    'articleSection': category ? category.name : 'সাহিত্য'
  };

  // Note: Google Review snippets only support specific schema types (Book, Product, Movie, etc.).
  // Attaching aggregateRating to BlogPosting/Article triggers "Review snippets: 1 invalid item detected" in Search Console.
  // We keep ratings on the site UI, while keeping BlogPosting schema 100% compliant with Google Search guidelines.
  return schema;
}

function getBookSchema(book) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Book',
    'name': book.title,
    'author': {
      '@type': 'Person',
      'name': book.author_name
    },
    'image': book.cover_image,
    'description': book.description || book.title,
    'offers': {
      '@type': 'Offer',
      'price': book.effective_price ? String(book.effective_price) : (book.discounted_price ? String(book.discounted_price).replace(/[^\d]/g, '') : ''),
      'priceCurrency': 'BDT',
      'availability': 'https://schema.org/InStock',
      'url': book.order_url || `${SITE_URL}/book/${book.slug}`
    }
  };
}

function getWebsiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['NewsMediaOrganization', 'Organization'],
        '@id': `${SITE_URL}/#organization`,
        'name': 'Payasti Magazine',
        'url': SITE_URL,
        'sameAs': ['https://www.facebook.com/payastimagazine/'],
        'logo': {
          '@type': 'ImageObject',
          '@id': `${SITE_URL}/#logo`,
          'url': `${SITE_URL}/images/Payasti-logo.png`,
          'contentUrl': `${SITE_URL}/images/Payasti-logo.png`,
          'inLanguage': 'bn-BD'
        }
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        'url': SITE_URL,
        'name': `${SITE_NAME} - ${TAGLINE}`,
        'publisher': { '@id': `${SITE_URL}/#organization` },
        'inLanguage': 'bn-BD',
        'potentialAction': {
          '@type': 'SearchAction',
          'target': `${SITE_URL}/?s={search_term_string}`,
          'query-input': 'required name=search_term_string'
        }
      },
      {
        '@type': 'WebPage',
        '@id': `${SITE_URL}/#webpage`,
        'url': `${SITE_URL}/`,
        'name': `${SITE_NAME} - ${TAGLINE} | ${SITE_SUBTITLE}`,
        'about': { '@id': `${SITE_URL}/#organization` },
        'isPartOf': { '@id': `${SITE_URL}/#website` },
        'inLanguage': 'bn-BD'
      }
    ]
  };
}

function getBreadcrumbSchema(items = []) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    'itemListElement': items.map((item, index) => ({
      '@type': 'ListItem',
      'position': index + 1,
      'name': item.name,
      'item': normalizeCanonicalUrl(item.url)
    }))
  };
}

function getSpellCheckerSchema() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${SITE_URL}/bangla-spell#webapp`,
        'name': 'পয়স্তি বাংলা বানান শুদ্ধিকরণ ও সংশোধন (Bangla Spell Checker)',
        'alternateName': [
          'অনলাইন বাংলা বানান পরীক্ষক',
          'Bangla Spell Checker',
          'Bengali Spelling Corrector',
          'বাংলা বানান শুদ্ধ করার টুল',
          'Bangla Banan Shuddhikoron'
        ],
        'url': `${SITE_URL}/bangla-spell`,
        'applicationCategory': 'UtilitiesApplication',
        'operatingSystem': 'All',
        'browserRequirements': 'Requires JavaScript. Requires HTML5.',
        'description': 'বাংলা একাডেমি প্রমিত বানানরীতি ও ১ লক্ষাধিক শব্দের অভিধান সম্বলিত ফ্রি অনলাইন বাংলা বানান পরীক্ষক ও শুদ্ধিকরণ সফটওয়্যার।',
        'inLanguage': 'bn-BD',
        'offers': {
          '@type': 'Offer',
          'price': '0',
          'priceCurrency': 'BDT'
        },
        'publisher': {
          '@type': 'Organization',
          'name': `${SITE_NAME} - ${TAGLINE}`,
          'url': SITE_URL,
          'logo': {
            '@type': 'ImageObject',
            'url': `${SITE_URL}/images/Payasti-logo.png`
          }
        }
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE_URL}/bangla-spell#faq`,
        'mainEntity': [
          {
            '@type': 'Question',
            'name': 'অনলাইন বাংলা বানান শুদ্ধিকরণ বা স্পেল চেকার টুল কী?',
            'acceptedAnswer': {
              '@type': 'Answer',
              'text': 'পয়স্তি বাংলা বানান শুদ্ধিকরণ হলো একটি আধুনিক ফ্রি অনলাইন টুল যা বাংলা একাডেমির প্রমিত বানানরীতি অনুসরণ করে যেকোনো বাংলা টেক্সটের ভুল বানান নিমেষেই সনাক্ত করে এবং এক ক্লিকে সঠিক রূপ সাজেস্ট করে।'
            }
          },
          {
            '@type': 'Question',
            'name': 'কীভাবে অনলাইনে বাংলা বানান পরীক্ষা ও সংশোধন করবেন?',
            'acceptedAnswer': {
              '@type': 'Answer',
              'text': 'এডিটরে আপনার বাংলা লেখা পেস্ট বা টাইপ করুন। ভুল শব্দগুলোর নিচে লাল দাগ আসবে। ভুল শব্দের ওপর ক্লিক করে অথবা ডানপাশের ভুলের তালিকা থেকে শুদ্ধ শব্দে ক্লিক করলেই তা এডিটরে সঙ্গে সঙ্গে ঠিক হয়ে যাবে।'
            }
          },
          {
            '@type': 'Question',
            'name': 'এই টুলটি কি বাংলা একাডেমির নতুন প্রমিত বানান নিয়ম মানে?',
            'acceptedAnswer': {
              '@type': 'Answer',
              'text': 'হ্যাঁ, এটি সম্পূর্ণভাবে বাংলা একাডেমির আধুনিক প্রমিত বানানরীতি ও ১,০০,০০০+ প্রমিত শব্দের অভিধান দ্বারা পরিচালিত।'
            }
          },
          {
            '@type': 'Question',
            'name': 'পয়স্তি বানান পরীক্ষক কি বিনামূল্যে ব্যবহার করা যায়?',
            'acceptedAnswer': {
              '@type': 'Answer',
              'text': 'হ্যাঁ, কোনো প্রকার লগইন বা সাবস্ক্রিপশন ছাড়াই যেকোনো লেখক, শিক্ষার্থী ও পেশাজীবী বিনামূল্যে সীমাহীন লেখা বানান শুদ্ধ করতে পারবেন।'
            }
          }
        ]
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${SITE_URL}/bangla-spell#breadcrumb`,
        'itemListElement': [
          {
            '@type': 'ListItem',
            'position': 1,
            'name': 'হোম',
            'item': `${SITE_URL}/`
          },
          {
            '@type': 'ListItem',
            'position': 2,
            'name': 'বাংলা বানান শুদ্ধিকরণ',
            'item': `${SITE_URL}/bangla-spell`
          }
        ]
      }
    ]
  };
}

function getAuthorProfileSchema(author, breadcrumbs = []) {
  const authorSlug = author.nicename || author.username || '';
  const profileUrl = normalizeCanonicalUrl(`/author/${authorSlug}`);
  const authorBio = author.bio || `${author.display_name} এর পয়স্তি ম্যাগাজিনে প্রকাশিত সকল কবিতা, গল্প, প্রবন্ধ ও সাহিত্য সৃষ্টি।`;
  let authorAvatar = author.avatar || `${SITE_URL}/images/Payasti-logo.png`;
  if (authorAvatar && !authorAvatar.startsWith('http://') && !authorAvatar.startsWith('https://')) {
    authorAvatar = `${SITE_URL}${authorAvatar.startsWith('/') ? '' : '/'}${authorAvatar}`;
  }

  const graph = [
    {
      '@type': 'ProfilePage',
      '@id': `${profileUrl}#profilepage`,
      'url': profileUrl,
      'name': `${author.display_name} - লেখকের প্রোফাইল ও রচনাসমগ্র`,
      'isPartOf': { '@id': `${SITE_URL}/#website` },
      'mainEntity': { '@id': `${profileUrl}#person` }
    },
    {
      '@type': 'Person',
      '@id': `${profileUrl}#person`,
      'name': author.display_name,
      'alternateName': authorSlug,
      'description': authorBio,
      'image': authorAvatar,
      'jobTitle': 'লেখক ও সাহিত্য সাধক',
      'worksFor': {
        '@type': 'Organization',
        'name': `${SITE_NAME} - ${TAGLINE}`,
        'url': SITE_URL
      },
      'url': profileUrl
    }
  ];

  if (breadcrumbs && breadcrumbs.length) {
    graph.push(getBreadcrumbSchema(breadcrumbs));
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph
  };
}

module.exports = {
  generateSeoMeta,
  getArticleSchema,
  getBookSchema,
  getWebsiteSchema,
  getBreadcrumbSchema,
  getSpellCheckerSchema,
  getAuthorProfileSchema,
  normalizeCanonicalUrl
};
