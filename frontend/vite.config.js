import { VitePWA } from 'vite-plugin-pwa';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'path';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, copyFileSync, cpSync, mkdirSync } from 'fs';
import { createHash } from 'crypto';

function getHtmlPages(dir, baseDir = '') {
  let results = {};
  try {
    const list = readdirSync(dir);
    list.forEach(file => {
      const fullPath = resolve(dir, file);
      const stat = statSync(fullPath);
      if (stat && stat.isDirectory()) {
        if (file === 'admin' && process.env.NEWKET_APP_TARGET !== 'admin') return;
        results = { ...results, ...getHtmlPages(fullPath, `${baseDir}${file}_`) };
      } else if (file.endsWith('.html')) {
        const name = file.replace('.html', '');
        const key = baseDir ? `${baseDir}${name}` : name;
        results[key] = fullPath;
      }
    });
  } catch (e) {
    console.warn('Erreur lors de la lecture du dossier :', e);
  }
  return results;
}

function getCurrentVersion() {
  try {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));
    return pkg.version || process.env.npm_package_version || 'local';
  } catch (_) {
    return process.env.npm_package_version || 'local';
  }
}

const currentPkgVer = getCurrentVersion();
const deployTag = process.env.VERCEL_DEPLOYMENT_ID
  || process.env.VERCEL_GIT_COMMIT_SHA
  || Date.now();
const buildVersion = `${currentPkgVer}-${deployTag}`;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const sentryAuthToken = env.SENTRY_AUTH_TOKEN || process.env.SENTRY_AUTH_TOKEN;

  return {
  plugins: [
    ...(sentryAuthToken ? [sentryVitePlugin({
      org: 'sityzen',
      project: 'newket-frontend',
      authToken: sentryAuthToken,
      sourcemaps: {
        filesToDeleteAfterUpload: ['./dist/**/*.map'],
      },
    })] : []),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      workbox: {
        navigateFallback: null,
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,svg}', 'icons/*.png', 'favicon-*.png'],
        maximumFileSizeToCacheInBytes: 5000000,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly'
          },
          {
            urlPattern: ({ request, url }) =>
              request.destination === 'image' && url.origin === self.location.origin,
            handler: 'CacheFirst',
            options: {
              cacheName: 'newket-local-images',
              expiration: {
                maxEntries: 80,
                maxAgeSeconds: 30 * 24 * 60 * 60
              }
            }
          }
        ]
      },
      manifest: false // We already have a manifest.json manually generated
    }),

    {
      name: 'newket-html-inject',
      enforce: 'pre',
      transformIndexHtml(html, ctx) {
        const path = ctx.path || '';
        const filename = ctx.filename || '';
        const isSimulateurPage = path.includes('/simulateur') || filename.includes('simulateur');
        const isMinimalPage = path.includes('/login') || path.includes('/choose-role') || path.includes('/reset-password') || path.includes('/seller-onboarding') || path.includes('/lens');
        const isAdminPage = path.includes('/admin/') || path.endsWith('/admin') || path.includes('/pages/admin/') || filename.includes('/admin/') || filename.includes('\\admin\\');
        const isDashboardPage = path.includes('-dashboard') || path.includes('/customer-dashboard') || path.includes('/vendor-dashboard');
        const isHomePage = (path === '/' || path === '/index.html' || path.endsWith('/index.html') || filename.endsWith('index.html')) && !isAdminPage;

        // Inject build version meta tag into every page
        html = html.replace(
          '<meta charset="UTF-8">',
          `<meta charset="UTF-8">\n    <meta name="app-version" content="${currentPkgVer}">\n    <meta name="newket-version" content="${buildVersion}">`
        );

        // Inject geo meta tags (Kinshasa / RDC) into every page if not already present
        if (!html.includes('geo.region')) {
          html = html.replace(
            '<meta name="newket-version"',
            `<meta name="geo.region" content="CD-KN">\n    <meta name="geo.placename" content="Kinshasa, République Démocratique du Congo">\n    <meta name="geo.position" content="-4.3276;15.3136">\n    <meta name="ICBM" content="-4.3276, 15.3136">\n    <meta name="newket-version"`
          );
        }

        if (!html.includes('pwa-ios-update.js')) {
          html = html.replace(
            '</head>',
            `  <script src="/js/pwa-ios-update.js" defer></script>\n  <script src="/js/mobile-fix.js" defer></script>\n</head>`
          );
        }
        
        let newHtml = html;
        let rootPath = '/';
        
        if (!isAdminPage && !isSimulateurPage) {
          if (isMinimalPage) {
            let minimalHtml = readFileSync(resolve(__dirname, 'src/partials/header-minimal.html'), 'utf8');
            minimalHtml = minimalHtml.replace(/\{\{ROOT\}\}/g, rootPath);
            newHtml = newHtml.replace('<div id="header-placeholder"></div>', minimalHtml);
          } else if (!isDashboardPage) {
            // Render the main header as part of the initial HTML response. The
            // ComponentLoader still refreshes its auth-dependent links later,
            // but visitors no longer see an empty header until JavaScript runs.
            let headerHtml = readFileSync(resolve(__dirname, 'src/partials/header.html'), 'utf8');
            headerHtml = headerHtml.replace(/\{\{ROOT\}\}/g, rootPath);
            headerHtml = headerHtml.replace(/\{\{AUTH_ONLY_START\}\}/g, '').replace(/\{\{AUTH_ONLY_END\}\}/g, '');
            headerHtml = headerHtml.replace(/{{ACCOUNT_PATH}}/g, 'login');
            newHtml = newHtml.replace('<div id="header-placeholder"></div>', headerHtml);




            if (isHomePage) {
  
  
  
              let footerHtml = readFileSync(resolve(__dirname, 'src/partials/footer.html'), 'utf8');
              footerHtml = footerHtml.replace(/\{\{ROOT\}\}/g, rootPath);
              footerHtml = footerHtml.replace(/\{\{AUTH_ONLY_START\}\}/g, '').replace(/\{\{AUTH_ONLY_END\}\}/g, '');
              newHtml = newHtml.replace('<div id="footer-placeholder"></div>', footerHtml);
            } else {
              newHtml = newHtml.replace('<div id="footer-placeholder"></div>', '');
            }

            // Pre-render mobile bottom navigation so it appears immediately with 0ms delay / no FOUC
            let bottomNavHtml = readFileSync(resolve(__dirname, 'src/partials/mobile-bottom-nav.html'), 'utf8');
            bottomNavHtml = bottomNavHtml.replace(/\{\{ROOT\}\}/g, rootPath);
            if (newHtml.includes('<div id="mobile-nav-placeholder"></div>')) {
              newHtml = newHtml.replace('<div id="mobile-nav-placeholder"></div>', bottomNavHtml);
            } else if (!newHtml.includes('id="mobileBottomNav"')) {
              newHtml = newHtml.replace('</body>', `${bottomNavHtml}\n</body>`);
            }
          }
        }
        
        return newHtml;
      }
    },
    {
      name: 'newket-service-worker-build-version',
      closeBundle() {
        const swPath = resolve(__dirname, 'dist/sw.js');
        const customSwPath = resolve(__dirname, 'public/sw.js');
        try {
          let source = readFileSync(swPath, 'utf8');
          source = source.replaceAll('__NEWKET_BUILD_VERSION__', buildVersion);

          // Inject custom push & notificationclick handlers from public/sw.js if not already present
          if (existsSync(customSwPath) && !source.includes("event.data?.type === 'chat-message'")) {
            const customSw = readFileSync(customSwPath, 'utf8');
            const pushStart = customSw.indexOf("self.addEventListener('push'");
            const fetchStart = customSw.indexOf("// Fetch Event");
            if (pushStart !== -1) {
              const pushHandlers = fetchStart !== -1 
                ? customSw.slice(pushStart, fetchStart)
                : customSw.slice(pushStart);
              source += '\n\n/* NewKet Web Push & Notification Handlers */\n' + pushHandlers.trim() + '\n';
            }
          }

          writeFileSync(swPath, source, 'utf8');
        } catch (err) {
          console.warn('[NewKet] Unable to stamp service worker build version:', err?.message || err);
        }
      }
    },
    {
      name: 'newket-manifest-build-version',
      closeBundle() {
        const manifestPath = resolve(__dirname, 'dist/manifest.json');
        try {
          const source = readFileSync(manifestPath, 'utf8');
          writeFileSync(
            manifestPath,
            source.replaceAll('__NEWKET_BUILD_VERSION__', buildVersion),
            'utf8'
          );
          console.log(`[NewKet] manifest.json stamped with version: ${buildVersion}`);
        } catch (err) {
          console.warn('[NewKet] Unable to stamp manifest build version:', err?.message || err);
        }
      }
    },
    {
      name: 'newket-icon-version-hash',
      closeBundle() {
        // Calcule un hash court du fichier icône principal.
        // Si l'icône change → hash change → ICON_VERSION change → bandeau iOS affiché.
        // Si seul le code change → icône inchangée → même hash → rien affiché.
        const iconPath = resolve(__dirname, 'public/icons/icon-512-v2.png');
        const pwaScriptPath = resolve(__dirname, 'dist/js/pwa-ios-update.js');
        try {
          const iconBuffer = readFileSync(iconPath);
          const iconHash = createHash('sha256').update(iconBuffer).digest('hex').slice(0, 8);
          const source = readFileSync(pwaScriptPath, 'utf8');
          writeFileSync(
            pwaScriptPath,
            source.replaceAll('__NEWKET_ICON_VERSION__', iconHash),
            'utf8'
          );
          console.log(`[NewKet] Icon version hash: ${iconHash}`);
        } catch (err) {
          console.warn('[NewKet] Unable to stamp icon version hash:', err?.message || err);
        }
      }
    },
    {
      name: 'newket-copy-error-pages-to-dist-root',
      closeBundle() {
        ['404.html', '500.html', '504.html'].forEach((page) => {
          const srcPath = resolve(__dirname, `dist/src/pages/${page}`);
          const destPath = resolve(__dirname, `dist/${page}`);
          if (existsSync(srcPath)) {
            copyFileSync(srcPath, destPath);
          }
        });
        console.log('[NewKet] Error pages copied to dist root for Vercel/CDN fallbacks.');

        const adminSrc = resolve(__dirname, 'dist/src/pages/admin');
        const adminDest = resolve(__dirname, 'dist/admin');
        if (process.env.NEWKET_APP_TARGET === 'admin' && existsSync(adminSrc)) {
          mkdirSync(adminDest, { recursive: true });
          cpSync(adminSrc, adminDest, { recursive: true });
          if (process.env.NEWKET_APP_TARGET === 'admin') {
            const adminIndex = resolve(adminSrc, 'index.html');
            const adminLogin = resolve(adminSrc, 'login.html');
            if (existsSync(adminIndex)) copyFileSync(adminIndex, resolve(__dirname, 'dist/index.html'));
            if (existsSync(adminLogin)) copyFileSync(adminLogin, resolve(__dirname, 'dist/login.html'));
          }
          console.log('[NewKet] Admin pages copied to dist/admin for Capacitor / local scheme fallbacks.');
        }
      }
    },
    {
      name: 'newket-pretty-url-rewrites',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          try {
            const originalUrl = req.url || '';
            const legacyProduct = originalUrl.match(/^\/boutique\/[^/?#]+\/produit\/([^/?#]+)\/?(?:\?.*)?$/i);
            const prettyProduct = originalUrl.match(/^\/boutique\/[^/?#]+\/([^/?#]+)\/(?:[0-9]{1,3})\/newket\/?(?:\?.*)?$/i);
            const pMatch = legacyProduct || prettyProduct;
            if (pMatch) {
              const productToken = pMatch[1];
              const url = new URL(originalUrl, 'http://localhost');
              if (/^(prod-[a-z0-9-]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(productToken)) {
                url.searchParams.set('id', productToken);
              }
              req.url = `/src/pages/product.html?${url.searchParams.toString()}`;
              return next();
            }

            const m = originalUrl.match(/^\/boutique\/([^/?#]+)(?:\/NewKet)?\/?(?:\?.*)?$/i);
            if (m) {
              const slug = m[1];
              const url = new URL(originalUrl, 'http://localhost');
              url.searchParams.set('shop', slug);
              req.url = `/src/pages/shop.html?${url.searchParams.toString()}`;
              return next();
            }

            // /facture/:orderId/pdf → /api/payments/invoice/:orderId/pdf
            const facturePdfMatch = originalUrl.match(/^\/facture\/([^/?#]+)\/pdf(?:\?(.*))?$/i);
            if (facturePdfMatch) {
              const qs = facturePdfMatch[2] ? `?${facturePdfMatch[2]}` : '';
              req.url = `/api/payments/invoice/${encodeURIComponent(facturePdfMatch[1])}/pdf${qs}`;
              return next();
            }

            // /facture/:orderId → invoice-verify
            const factureMatch = originalUrl.match(/^\/facture\/([^/?#]+)(?:\?.*)?$/i);
            if (factureMatch) {
              const url = new URL(originalUrl, 'http://localhost');
              url.searchParams.set('order_id', factureMatch[1]);
              req.url = `/src/pages/invoice-verify.html?${url.searchParams.toString()}`;
              return next();
            }

            // Pretty URL dev rewrites: /catalog → /src/pages/catalog.html
            // Only single-segment paths with no dots (to exclude assets & HMR URLs)
            const rootPages = ["404", "500", "504", "about", "achat", "catalog", "choose-role", "customer-dashboard", "faq", "favorites", "invoice-verify", "kinshasa", "lens", "login", "mentions-legales", "notifications", "payment-cancel", "payment-success", "privacy", "product", "promo", "publish", "reset-password", "seller-onboarding", "seller", "settings", "shop", "shops", "simulateur", "simulateurV2", "simulateurV3", "simulateurV4", "support", "system-health", "terms", "vendor-dashboard"];
            const simplePage = originalUrl.match(/^\/([^/?#.@]+)(?:\.html)?(\?.*)?$/i);
            if (simplePage && rootPages.includes(simplePage[1])) {
              req.url = `/src/pages/${simplePage[1]}.html${simplePage[2] || ''}`;
              return next();
            }

            // /admin/xxx → /src/pages/admin/xxx.html
            if (originalUrl.startsWith('/admin/')) {
              const url = new URL(originalUrl, 'http://localhost');
              let pathname = url.pathname;
              if (!pathname.includes('.')) pathname += '.html';
              req.url = `/src/pages${pathname}${url.search}`;
              return next();
            }
          } catch {
          }
          next();
        });
      }
    }
  ],
  server: {
    host: '0.0.0.0',
    port: 5173,
    headers: {
      'Content-Security-Policy': [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'self'",
        "form-action 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://code.iconify.design https://va.vercel-scripts.com https://unpkg.com https://cdnjs.cloudflare.com https://www.googletagmanager.com https://www.google-analytics.com https://cdn.jsdelivr.net https://browser.sentry-cdn.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' data: http://localhost:3000 http://127.0.0.1:3000 http://localhost:8000 http://127.0.0.1:8000 https://newket.onrender.com https://newket.vercel.app https://api.cloudinary.com http://192.168.1.92:3000 http://192.168.1.81:3000 ws://localhost:5173 wss://localhost:5173 ws://192.168.1.92:5173 wss://192.168.1.92:5173 ws://192.168.1.81:5173 wss://192.168.1.81:5173 https://unpkg.com https://cdn.jsdelivr.net https://*.supabase.co wss://*.supabase.co https://vitals.vercel-insights.com https://*.ingest.sentry.io https://*.sentry.io https://*.ingest.de.sentry.io https://api.iconify.design https://api.simplesvg.com https://api.unisvg.com https://fonts.googleapis.com https://fonts.gstatic.com https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com https://generativelanguage.googleapis.com https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co",
        "media-src 'self' blob: https:",
        "worker-src 'self' blob:",
        "frame-src 'self'",
        "manifest-src 'self'",
      ].join('; '),
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path
      }
    },
    hmr: {
      host: 'localhost',
      port: 5173,
      protocol: 'ws',
    }
  },
  root: '.',
  envDir: './',
  publicDir: './public',
  build: {
    outDir: './dist',
    emptyOutDir: true,
    sourcemap: sentryAuthToken ? 'hidden' : false,
    rollupOptions: {
      input: {
        ...(process.env.NEWKET_APP_TARGET === 'admin' ? {} : { main: resolve(__dirname, 'index.html') }),
        ...getHtmlPages(process.env.NEWKET_APP_TARGET === 'admin' ? resolve(__dirname, 'src/pages/admin') : resolve(__dirname, 'src/pages'))
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('@supabase')) {
              return 'vendor-supabase';
            }
            return 'vendor';
          }
        }
      }
    }  },
  optimizeDeps: {
    exclude: ['@xenova/transformers', 'onnxruntime-web', 'onnxruntime-node']
  }
  };
});


// Trigger Vite restart

// Test

// Test2


