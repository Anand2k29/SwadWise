import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Camera,
  Check,
  ChevronRight,
  CircleHelp,
  ExternalLink,
  Flame,
  Globe2,
  Heart,
  Home,
  Leaf,
  Lightbulb,
  Minus,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Sprout,
  Upload,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';
import { demoProducts } from './data/products';
import { explainIngredients } from './data/indianAdditives';
import { extractLabelWithWorkersAi, lookupBarcode } from './lib/api';
import {
  decodeBarcodeFromFile,
  startEnhancedCameraScanner,
  type CameraDeviceSummary,
  type CameraScannerHandle,
} from './lib/barcodeScanner';
import { rotateImageFile90 } from './lib/imageUtils';
import { runOnDeviceOcr, warmupPaddleOcr, type OcrEngineChoice } from './lib/ocrEngine';
import {
  buildPlainEnglishTakeaways,
  compressImageToBase64,
  parseNutritionLabelText,
} from './lib/ocrParser';
import { calculateScore, scoreLabel } from './lib/score';
import {
  findHealthierSwaps,
  getCatalogSummary,
  getCategoryBenchmark,
  predictProductInsights,
  searchIndianCatalog,
} from './lib/trainedModels';
import type { NutritionFacts, Product, Screen } from './types';

const copy = {
  en: {
    home: 'Home',
    scan: 'Scan food',
    basket: 'Smart basket',
    insights: 'My food lens',
    alerts: 'Smart alerts',
    profile: 'Profile',
    hello: 'Make every food choice count.',
    today: 'Your food snapshot',
    scans: 'Scans this week',
    basketItems: 'Basket items',
    saved: 'Helpful swaps',
    quick: 'What would you like to do?',
    barcode: 'Scan a barcode',
    label: 'Read a food label',
    basketAction: 'Check my basket',
    recent: 'Recently explored',
    view: 'View all',
    trust: 'Know what goes into your food',
    trustSub: 'Clear labels. Better decisions. Your way.',
    start: 'Start scanning',
    weekly: 'Your week, at a glance',
  },
  hi: {
    home: 'होम',
    scan: 'खाना स्कैन करें',
    basket: 'स्मार्ट बास्केट',
    insights: 'मेरी पसंद',
    alerts: 'स्मार्ट अलर्ट',
    profile: 'प्रोफ़ाइल',
    hello: 'हर खाने का चुनाव समझदारी से करें।',
    today: 'आपकी फूड झलक',
    scans: 'इस हफ्ते स्कैन',
    basketItems: 'बास्केट आइटम',
    saved: 'बेहतर विकल्प',
    quick: 'आप क्या करना चाहेंगे?',
    barcode: 'बारकोड स्कैन करें',
    label: 'फूड लेबल पढ़ें',
    basketAction: 'बास्केट जांचें',
    recent: 'हाल ही में देखे गए',
    view: 'सभी देखें',
    trust: 'जानें, आपके खाने में क्या है',
    trustSub: 'साफ जानकारी। बेहतर फैसले। आपके तरीके से।',
    start: 'स्कैन शुरू करें',
    weekly: 'आपका हफ्ता',
  },
};

const EMPTY_NUTRITION: NutritionFacts = {
  energy: null,
  sugar: null,
  satFat: null,
  sodium: null,
  fibre: null,
  protein: null,
};

function getEffectiveScore(p: Product): number | null {
  return typeof p.score === 'number' ? p.score : calculateScore(p.nutrition);
}

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(fallback) && !Array.isArray(parsed) ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

function readStoredLanguage(): 'en' | 'hi' {
  try {
    return localStorage.getItem('swadwise-language') === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

function isSupportedImageFile(file: File): string | null {
  if (!file || file.size === 0) return 'Selected file is empty. Please choose another photo.';
  if (file.size > 20 * 1024 * 1024) {
    return 'Image exceeds 20 MB. Please capture or upload a smaller photo.';
  }
  const hasImageMime = file.type.startsWith('image/');
  const hasImageExt = /\.(jpe?g|png|webp|bmp|gif|heic|heif)$/i.test(file.name);
  if (!hasImageMime && !hasImageExt) {
    return 'Unsupported file type. Please choose a JPG, PNG, or WEBP food label photo.';
  }
  return null;
}

function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [language, setLanguage] = useState<'en' | 'hi'>(readStoredLanguage);
  const t = copy[language];

  const [products, setProducts] = useState<Product[]>(demoProducts);
  const [selected, setSelected] = useState<Product | null>(null);
  const [basket, setBasket] = useState<string[]>(() =>
    readStorageJson('swadwise-basket', ['p1', 'p2', 'p4'])
  );
  const [barcode, setBarcode] = useState('');
  const [lastDecodedCode, setLastDecodedCode] = useState<string | null>(null);
  const [scanMode, setScanMode] = useState<'barcode' | 'label'>('barcode');
  const [cameraOn, setCameraOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'info' | 'error' | 'success'>('info');
  const [ocrText, setOcrText] = useState('');
  const [ocrNotes, setOcrNotes] = useState<string[]>([]);
  const [ocrNutrition, setOcrNutrition] = useState<NutritionFacts>(EMPTY_NUTRITION);
  const [ocrAllergens, setOcrAllergens] = useState<string[]>([]);
  const [ocrMode, setOcrMode] = useState<OcrEngineChoice | 'workers-ai'>('auto');
  const [ocrStatusBadge, setOcrStatusBadge] = useState<string>('SMART HYBRID OCR');
  const [lastLabelFile, setLastLabelFile] = useState<File | null>(null);
  const [labelPreviewUrl, setLabelPreviewUrl] = useState<string | null>(null);
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [failedBarcodeFile, setFailedBarcodeFile] = useState<File | null>(null);
  const [prefs, setPrefs] = useState<string[]>(() =>
    readStorageJson('swadwise-prefs', ['Lower added sugar', 'More fibre'])
  );

  function notify(text: string, tone: 'info' | 'error' | 'success' = 'info') {
    setMessage(text);
    setMessageTone(tone);
  }
  const [alertsRead, setAlertsRead] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualBrand, setManualBrand] = useState('');
  const [manualCategory, setManualCategory] = useState('Packaged food');
  const [manualIngredients, setManualIngredients] = useState('');
  const [catalogQuery, setCatalogQuery] = useState('');

  const catalogSummary = useMemo(() => getCatalogSummary(), []);
  const catalogResults = useMemo(
    () => searchIndianCatalog(catalogQuery, 8),
    [catalogQuery]
  );
  const mlInsights = useMemo(() => {
    const hasInput = Boolean(manualName.trim() || manualIngredients.trim() || ocrText.trim());
    return hasInput
      ? predictProductInsights(manualName, manualBrand, manualIngredients || ocrText)
      : null;
  }, [manualName, manualBrand, manualIngredients, ocrText]);

  const [cameraRes, setCameraRes] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<CameraDeviceSummary[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | undefined>(undefined);

  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerHandleRef = useRef<CameraScannerHandle | null>(null);
  const activeCameraIdRef = useRef<string | undefined>(undefined);
  const lookupInFlightRef = useRef<string | null>(null);
  const handleLookupRef = useRef<(code?: string, fromCamera?: boolean) => Promise<void>>(
    async () => undefined
  );

  const basketProducts = useMemo(
    () => basket.map((id) => products.find((p) => p.id === id)).filter((p): p is Product => Boolean(p)),
    [basket, products]
  );

  const basketScores = useMemo(
    () =>
      basketProducts
        .map((p) => getEffectiveScore(p))
        .filter((s): s is number => typeof s === 'number'),
    [basketProducts]
  );

  const basketAverage = basketScores.length
    ? Math.round(basketScores.reduce((sum, s) => sum + s, 0) / basketScores.length)
    : null;

  const basketHighlights = useMemo(() => {
    const highSugarOrSodium = basketProducts.filter(
      (p) =>
        (p.nutrition.sugar !== null && p.nutrition.sugar >= 10) ||
        (p.nutrition.sodium !== null && p.nutrition.sodium >= 400)
    );
    const fibreRich = basketProducts.filter(
      (p) => p.nutrition.fibre !== null && p.nutrition.fibre >= 6
    );
    const unconfirmedCount = basketProducts.filter((p) => !p.variantConfirmed).length;
    const missingScoreCount = basketProducts.filter((p) => getEffectiveScore(p) === null).length;
    return { highSugarOrSodium, fibreRich, unconfirmedCount, missingScoreCount };
  }, [basketProducts]);

  useEffect(() => {
    try {
      localStorage.setItem('swadwise-language', language);
    } catch {
      // Ignore storage write failures.
    }
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    try {
      localStorage.setItem('swadwise-basket', JSON.stringify(basket));
    } catch {
      // Ignore storage write failures.
    }
  }, [basket]);

  useEffect(() => {
    try {
      localStorage.setItem('swadwise-prefs', JSON.stringify(prefs));
    } catch {
      // Ignore storage write failures.
    }
  }, [prefs]);

  useEffect(() => {
    if (screen === 'scan' && scanMode === 'label') {
      warmupPaddleOcr();
    }
  }, [screen, scanMode]);

  useEffect(() => {
    if ((screen !== 'scan' || scanMode !== 'barcode') && cameraOn) {
      setCameraOn(false);
    }
  }, [screen, scanMode, cameraOn]);

  useEffect(() => {
    if (!cameraOn) return;
    const onHide = () => {
      if (document.hidden) setCameraOn(false);
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [cameraOn]);

  useEffect(() => {
    if (!cameraOn || screen !== 'scan' || scanMode !== 'barcode' || !videoRef.current) return;
    const abortCtrl = new AbortController();
    setCameraRes('Starting HD camera…');
    setTorchOn(false);

    const start = async () => {
      const handle = await startEnhancedCameraScanner({
        video: videoRef.current!,
        deviceId: selectedCameraId,
        signal: abortCtrl.signal,
        onResolution: (label, hasTorch) => {
          if (!abortCtrl.signal.aborted) {
            setCameraRes(label);
            setTorchSupported(hasTorch);
          }
        },
        onDevicesReady: (devices, activeId) => {
          if (!abortCtrl.signal.aborted) {
            setCameraDevices(devices);
            activeCameraIdRef.current = activeId;
          }
        },
        onDetected: async (code) => {
          if (abortCtrl.signal.aborted) return;
          setBarcode(code);
          setLastDecodedCode(code);
          setCameraOn(false);
          setCameraRes('');
          await handleLookupRef.current(code, true);
        },
        onError: (errMsg) => {
          if (!abortCtrl.signal.aborted) {
            notify(errMsg, 'error');
            setCameraOn(false);
            setCameraRes('');
          }
        },
      });

      if (abortCtrl.signal.aborted) {
        handle.stop();
        return;
      }
      scannerHandleRef.current = handle;
    };

    start();
    return () => {
      abortCtrl.abort();
      scannerHandleRef.current?.stop();
      scannerHandleRef.current = null;
      setCameraRes('');
      setTorchOn(false);
    };
  }, [cameraOn, selectedCameraId, screen, scanMode]);

  async function handleLookup(code = barcode, fromCamera = false) {
    const cleaned = code.replace(/\s/g, '');
    if (!cleaned) {
      notify('Enter a barcode number first, or tap one of the demo barcodes below.', 'error');
      return;
    }
    if (!/^\d{8,14}$/.test(cleaned)) {
      notify('Invalid barcode format. Enter 8–14 numeric digits (e.g. 8901058001235).', 'error');
      return;
    }
    if (lookupInFlightRef.current === cleaned) return;
    lookupInFlightRef.current = cleaned;
    setBusy(true);
    notify(
      fromCamera
        ? `Decoded barcode ${cleaned}. Checking catalogue…`
        : `Checking catalogue for ${cleaned}…`,
      'info'
    );

    try {
      const result = await lookupBarcode(cleaned);
      if (result.product) {
        const matchedProduct: Product = {
          ...result.product,
          matchType: result.match || result.product.matchType || 'prototype-catalogue',
          variantConfirmed: false,
        };
        setProducts((prev) => [matchedProduct, ...prev.filter((p) => p.id !== matchedProduct.id)]);
        setSelected(matchedProduct);
        setScreen('scan');
        notify(
          `Catalogue match found (${matchedProduct.matchType}). Please confirm the exact pack & variant on hand.`,
          'success'
        );
      } else {
        notify(
          result.notice ||
            'No confirmed match found in catalogue. Try another photo or enter details manually.',
          'error'
        );
        setShowManual(true);
      }
    } catch (err) {
      const localFallback = demoProducts.find((p) => p.barcode === cleaned);
      if (localFallback) {
        const matchedProduct: Product = {
          ...localFallback,
          matchType: 'prototype-catalogue',
          variantConfirmed: false,
        };
        setProducts((prev) => [matchedProduct, ...prev.filter((p) => p.id !== matchedProduct.id)]);
        setSelected(matchedProduct);
        setScreen('scan');
        notify(
          'Matched in local demo catalogue (Worker API offline). Confirm exact pack before relying on it.',
          'info'
        );
      } else {
        const errMsg = err instanceof Error ? err.message : 'Lookup unavailable.';
        notify(`${errMsg} Add product details manually or scan the label photo.`, 'error');
        setShowManual(true);
      }
    } finally {
      lookupInFlightRef.current = null;
      setBusy(false);
    }
  }
  handleLookupRef.current = handleLookup;

  const xrayAdditives = useMemo(() => {
    const rawList = (manualIngredients || ocrText)
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return explainIngredients(rawList);
  }, [manualIngredients, ocrText]);

  const xrayIngredientsList = useMemo(
    () =>
      (manualIngredients || '')
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    [manualIngredients]
  );

  const xrayScore = useMemo(() => calculateScore(ocrNutrition), [ocrNutrition]);
  const xrayTakeaways = useMemo(
    () => buildPlainEnglishTakeaways(ocrNutrition, xrayIngredientsList, ocrAllergens),
    [ocrNutrition, xrayIngredientsList, ocrAllergens]
  );

  useEffect(() => {
    return () => {
      if (labelPreviewUrl) URL.revokeObjectURL(labelPreviewUrl);
    };
  }, [labelPreviewUrl]);

  async function scanBarcodeFromImage(file: File) {
    const fileErr = isSupportedImageFile(file);
    if (fileErr) {
      notify(fileErr, 'error');
      return;
    }
    setBusy(true);
    setFailedBarcodeFile(null);
    notify('Decoding barcode from image (multi-pass + Otsu)…', 'info');
    try {
      const code = await decodeBarcodeFromFile(file);
      setBarcode(code);
      setLastDecodedCode(code);
      await handleLookup(code, true);
    } catch (err) {
      setFailedBarcodeFile(file);
      const reason = err instanceof Error && err.message ? ` (${err.message})` : '';
      notify(
        `No barcode detected in that image${reason}. Enter the digits below OR send this photo to Label X-Ray (OCR).`,
        'error'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSnapAndDeepScan() {
    if (!scannerHandleRef.current) return;
    setBusy(true);
    notify('Capturing HD frame and running multi-scale deep scan…', 'info');
    try {
      const hit = await scannerHandleRef.current.deepScanCurrentFrame();
      if (hit) {
        setBarcode(hit);
        setLastDecodedCode(hit);
        setCameraOn(false);
        await handleLookup(hit, true);
      } else {
        notify(
          'Still no barcode lock — hold steady or click "Read Label Instead" to extract ingredients via OCR.',
          'error'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Deep frame scan failed.';
      notify(`${msg} Try uploading a closer photo or switching to Label X-Ray.`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleCaptureToOcr() {
    if (!scannerHandleRef.current) {
      notify('Camera feed is not ready yet. Please try again.', 'error');
      return;
    }
    const blob = await scannerHandleRef.current.captureFrameBlob();
    if (!blob) {
      notify('Could not capture a sharp camera frame. Hold steady and try again.', 'error');
      return;
    }
    const snapFile = new File([blob], 'camera-label.jpg', { type: 'image/jpeg' });
    setCameraOn(false);
    setScanMode('label');
    await runOcr(snapFile);
  }

  function openScan(mode: 'barcode' | 'label') {
    setScanMode(mode);
    setSelected(null);
    notify('', 'info');
    setScreen('scan');
    setShowManual(false);
  }

  function confirmProductVariant(productId: string) {
    setProducts((prev) =>
      prev.map((p) => (p.id === productId ? { ...p, variantConfirmed: true } : p))
    );
    setSelected((prev) => (prev && prev.id === productId ? { ...prev, variantConfirmed: true } : prev));
  }

  function addBasket(p: Product) {
    setBasket((v) => (v.includes(p.id) ? v : [...v, p.id]));
    notify(`${p.name} added to your basket.`, 'success');
  }

  function applyOcrParsing(text: string) {
    setOcrText(text);
    const parsed = parseNutritionLabelText(text);
    setOcrNutrition(parsed.nutrition);
    setOcrAllergens(parsed.detectedAllergens);
    setOcrNotes(parsed.notes);
    if (parsed.ingredients.length > 0 && !manualIngredients.trim()) {
      setManualIngredients(parsed.ingredients.join(', '));
    }
  }

  function saveManualProduct(fromOcr = false) {
    const resolvedName = manualName.trim() || manualBrand.trim();
    if (!resolvedName) {
      notify('Enter a product or brand name to save this report.', 'error');
      return;
    }

    const nutrition: NutritionFacts = fromOcr ? ocrNutrition : EMPTY_NUTRITION;
    const parsedIngredients = (manualIngredients || (fromOcr ? ocrText : ''))
      .split(/[,;\n]/)
      .map((x) => x.trim())
      .filter(Boolean);

    const predicted = predictProductInsights(
      resolvedName,
      manualBrand.trim(),
      parsedIngredients.join(', ')
    );
    const resolvedCategory =
      manualCategory === 'Packaged food' && predicted.categoryConfidence >= 45
        ? predicted.predictedCategory
        : manualCategory;

    const p: Product = {
      id: `manual-${Date.now()}`,
      barcode: barcode.trim() || 'Not provided',
      name: resolvedName,
      brand: manualBrand.trim() || 'Brand not provided',
      category: resolvedCategory,
      size: 'Not specified',
      score: null,
      scoreLabel: 'User-entered · unverified',
      ingredients: parsedIngredients,
      nutrition,
      allergens: fromOcr ? ocrAllergens : [],
      flags: [fromOcr ? 'OCR-assisted · unverified' : 'User-entered · unverified'],
      source: fromOcr ? 'On-device OCR (user reviewed)' : 'User-entered information',
      confidence: 'partial',
      updated: 'Just added',
      matchType: 'user-entered',
      variantConfirmed: true,
    };

    setProducts((v) => [p, ...v]);
    setSelected(p);
    setShowManual(false);
    notify('Product saved as unverified. Always verify against the physical pack.', 'success');
  }

  async function runOcr(file: File, overrideMode?: OcrEngineChoice | 'workers-ai') {
    const fileErr = isSupportedImageFile(file);
    if (fileErr) {
      notify(fileErr, 'error');
      return;
    }

    const mode = overrideMode ?? ocrMode;
    setLastLabelFile(file);
    setLabelPreviewUrl(URL.createObjectURL(file));
    setBusy(true);

    try {
      // Smart Hybrid ('auto') and explicit 'workers-ai' try Cloud Vision Waterfall first
      // (Gemini -> Groq -> OpenRouter -> Workers AI) because Vision LLMs read curved/glossy packs accurately.
      if (mode === 'auto' || mode === 'workers-ai') {
        notify('Analyzing label with Smart Vision AI (or falling back to on-device OCR)…', 'info');
        try {
          const imageBase64 = await compressImageToBase64(file);
          const aiRes = await extractLabelWithWorkersAi(imageBase64);
          if (aiRes.available && aiRes.draft) {
            const d = aiRes.draft;
            const autoName = d.productName || d.brand || '';
            if (autoName) setManualName(autoName);
            if (d.brand) setManualBrand(d.brand);
            if (d.ingredients.length) setManualIngredients(d.ingredients.join(', '));
            setOcrText(d.rawText || d.ingredients.join(', '));
            setOcrNutrition(d.nutrition);
            setOcrAllergens(d.allergens);
            const providerLabel = aiRes.provider || 'Cloud Vision AI';
            setOcrNotes([]);
            setOcrStatusBadge(providerLabel.toUpperCase());
            notify(
              `Read cleanly via ${providerLabel}. Check the numbers below against your packet.`,
              'success'
            );
            return;
          }
          if (mode === 'workers-ai' && aiRes.notice) {
            notify(`${aiRes.notice} Running on-device PaddleOCR/Tesseract…`, 'info');
          }
        } catch {
          // Continue cleanly to on-device OCR.
        }
      }

      notify(
        mode === 'tesseract'
          ? 'Preprocessing image and running Tesseract.js locally…'
          : 'Running on-device PaddleOCR PP-OCRv5 (with Tesseract fallback)…',
        'info'
      );

      const engineChoice: OcrEngineChoice = mode === 'workers-ai' ? 'auto' : mode;
      const result = await runOnDeviceOcr(file, engineChoice);
      applyOcrParsing(result.text);
      const confNote = result.avgConfidence !== null ? ` · avg confidence ${result.avgConfidence}%` : '';
      const lowConfTip =
        result.avgConfidence !== null && result.avgConfidence < 55
          ? ' Tip: Crop closely onto the white nutrition/ingredients box for sharper local OCR.'
          : '';
      const fbNote = result.fallbackReason ? ` (${result.fallbackReason})` : '';
      setOcrStatusBadge(result.engineUsed.toUpperCase());
      const emptyWarn = !result.text.trim();
      notify(
        emptyWarn
          ? `No readable text detected in this photo (${result.engineUsed}). Try Rotate 90°, closer lighting, or type values manually.`
          : `Extracted ${result.lineCount} lines via ${result.engineUsed} in ${(result.elapsedMs / 1000).toFixed(1)}s${confNote}${fbNote}.${lowConfTip}`,
        emptyWarn ? 'error' : 'success'
      );
    } catch (err) {
      const reason = err instanceof Error && err.message ? ` (${err.message})` : '';
      notify(
        `Could not read this image${reason}. Try rotating 90° or taking a sharper, well-lit photo.`,
        'error'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRotateAndRescan() {
    if (!lastLabelFile || busy) return;
    try {
      const rotated = await rotateImageFile90(lastLabelFile);
      await runOcr(rotated);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unable to rotate image.';
      notify(`Could not rotate image: ${reason}`, 'error');
    }
  }

  const nav: { id: Screen; label: string; icon: typeof Home }[] = [
    { id: 'home', label: t.home, icon: Home },
    { id: 'scan', label: t.scan, icon: ScanLine },
    { id: 'basket', label: t.basket, icon: ShoppingBasket },
    { id: 'insights', label: t.insights, icon: Heart },
    { id: 'alerts', label: t.alerts, icon: Bell },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <Sprout size={22} />
          </span>
          <span>
            swadwise<small>FOOD, MADE CLEAR</small>
          </span>
        </div>
        <div className="side-label">WORKSPACE</div>
        <nav>
          {nav.map((n) => (
            <button
              key={n.id}
              className={screen === n.id ? 'nav-item active' : 'nav-item'}
              onClick={() => {
                setScreen(n.id);
                setSelected(null);
              }}
            >
              <n.icon size={18} />
              <span>{n.label}</span>
              {n.id === 'alerts' && !alertsRead && <i className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="mini-tip">
            <div className="tip-icon">
              <Lightbulb size={17} />
            </div>
            <b>Small choices add up.</b>
            <p>Understand one label at a time.</p>
            <button onClick={() => setScreen('insights')}>
              Explore your food lens <ArrowRight size={13} />
            </button>
          </div>
          <button className="nav-item" onClick={() => setScreen('profile')}>
            <UserRound size={18} />
            <span>{t.profile}</span>
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="mobile-brand">
            <span className="brand-mark">
              <Sprout size={20} />
            </span>
            <b>swadwise</b>
          </div>
          <div className="breadcrumb">
            Workspace <ChevronRight size={13} />{' '}
            <strong>{nav.find((n) => n.id === screen)?.label || t.profile}</strong>
          </div>
          <div className="top-actions">
            <button
              className="language"
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
            >
              <Globe2 size={15} />
              {language === 'en' ? 'EN' : 'हिं'}
            </button>
            <button
              className="icon-button"
              onClick={() => {
                setScreen('alerts');
                setAlertsRead(true);
              }}
            >
              <Bell size={18} />
              {!alertsRead && <i />}
            </button>
            <button className="avatar" onClick={() => setScreen('profile')}>
              S
            </button>
          </div>
        </header>

        {screen === 'home' && (
          <div key="home" className="page">
            <section className="welcome">
              <div>
                <div className="eyebrow">
                  PROTOTYPE v0.1 <span className="live-dot" /> YOUR FOOD COMPANION
                </div>
                <h1>{t.hello}</h1>
                <p>
                  Make sense of ingredients, nutrition and everyday groceries — without the jargon.
                </p>
                <div className="welcome-actions">
                  <button className="primary" onClick={() => openScan('barcode')}>
                    <ScanLine size={17} />
                    {t.start}
                  </button>
                  <button className="text-button" onClick={() => setScreen('basket')}>
                    Explore smart basket <ArrowRight size={15} />
                  </button>
                </div>
              </div>
              <div className="hero-art">
                <img
                  src="/reference-images/swadwise-grocery-scan-concept.png"
                  alt="Groceries and a phone scanning a food barcode"
                />
                <div className="hero-stamp">
                  <span>
                    <ShieldCheck size={16} />
                  </span>
                  <b>
                    Clarity in
                    <br />
                    every choice
                  </b>
                </div>
              </div>
            </section>

            <div className="section-head">
              <div>
                <span className="eyebrow">YOUR OVERVIEW</span>
                <h2>{t.today}</h2>
              </div>
              <span className="date-pill">
                On this device <ChevronRight size={13} />
              </span>
            </div>
            <div className="stats-grid">
              <Stat
                icon={<ScanLine />}
                label={t.scans}
                value={String(products.length)}
                sub="Demo + scanned records"
              />
              <Stat
                icon={<ShoppingBasket />}
                label={t.basketItems}
                value={String(basketProducts.length)}
                sub={
                  basketAverage !== null
                    ? `Avg heuristic ${basketAverage}/100`
                    : 'Add scored items'
                }
              />
              <Stat
                icon={<Sprout />}
                label={t.saved}
                value={String(prefs.length)}
                sub="Active Food Lens filters"
              />
            </div>

            <div className="section-head">
              <div>
                <span className="eyebrow">GET STARTED</span>
                <h2>{t.quick}</h2>
              </div>
            </div>
            <div className="action-grid">
              <Action
                icon={<ScanLine />}
                title={t.barcode}
                desc="Identify a packaged food using its barcode."
                onClick={() => openScan('barcode')}
                color="mint"
              />
              <Action
                icon={<Camera />}
                title={t.label}
                desc="Photograph ingredients and nutrition information."
                onClick={() => openScan('label')}
                color="peach"
              />
              <Action
                icon={<ShoppingBasket />}
                title={t.basketAction}
                desc="Review multiple products together."
                onClick={() => setScreen('basket')}
                color="lavender"
              />
            </div>

            <div className="section-head">
              <div>
                <span className="eyebrow">PICK UP WHERE YOU LEFT OFF</span>
                <h2>{t.recent}</h2>
              </div>
              <button className="text-button" onClick={() => setScreen('scan')}>
                {t.view} <ArrowRight size={14} />
              </button>
            </div>
            <div className="recent-list">
              {products.slice(0, 4).map((p) => (
                <ProductRow
                  key={p.id}
                  p={p}
                  onClick={() => {
                    setSelected(p);
                    setScreen('scan');
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {screen === 'scan' && (
          <div key="scan" className="page">
            <div className="page-intro">
              <span className="eyebrow">FOOD SCANNER</span>
              <h1>Let’s understand this product.</h1>
              <p>
                Scan a barcode or photograph the back-of-pack label. We separate barcode decoding,
                catalogue matching, and exact-variant confirmation.
              </p>
            </div>

            <div className="scan-tabs">
              <button
                className={scanMode === 'barcode' ? 'selected' : ''}
                onClick={() => setScanMode('barcode')}
              >
                <ScanLine size={16} /> Barcode scan
              </button>
              <button
                className={scanMode === 'label' ? 'selected' : ''}
                onClick={() => setScanMode('label')}
              >
                <Camera size={16} /> Label photo (OCR)
              </button>
            </div>

            {scanMode === 'barcode' ? (
              <div className="scan-layout">
                <div className="panel scanner-panel">
                  <div className="panel-title">
                    <div>
                      <h3>Scan product barcode</h3>
                      <p>Hold the barcode inside the frame, or upload a barcode image.</p>
                    </div>
                    <span className="status-chip">
                      <span className="live-dot" />{' '}
                      {cameraOn ? `SCANNING ${cameraRes}` : 'CAMERA READY'}
                    </span>
                  </div>

                  {cameraOn ? (
                    <>
                      <div className="camera-box">
                        <video ref={videoRef} autoPlay muted playsInline />
                        <div className="scan-frame">
                          <i />
                          <i />
                          <i />
                          <i />
                          <span className="scan-laser" />
                        </div>
                        <div className="camera-controls">
                          {cameraDevices.length > 1 && (
                            <button
                              type="button"
                              className="camera-pill"
                              onClick={() => {
                                const curId = selectedCameraId ?? activeCameraIdRef.current;
                                const currentIdx = cameraDevices.findIndex(
                                  (d) => d.deviceId === curId
                                );
                                const next =
                                  cameraDevices[(currentIdx + 1) % cameraDevices.length];
                                if (next) setSelectedCameraId(next.deviceId);
                              }}
                            >
                              <RefreshCw size={13} /> Switch camera
                            </button>
                          )}
                          {torchSupported && (
                            <button
                              type="button"
                              className="camera-pill"
                              onClick={async () => {
                                const next = !torchOn;
                                const ok = await scannerHandleRef.current?.toggleTorch(next);
                                if (ok) setTorchOn(next);
                              }}
                            >
                              {torchOn ? 'Flash off' : 'Flash on'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="camera-close"
                            onClick={() => setCameraOn(false)}
                          >
                            <X size={17} />
                          </button>
                        </div>
                        <div className="camera-bottom-bar">
                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={handleSnapAndDeepScan}
                          >
                            <ScanLine size={14} /> Snap &amp; Deep-Scan
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={handleCaptureToOcr}
                          >
                            <Camera size={14} /> Read Label Instead
                          </button>
                        </div>
                      </div>
                      <p className="helper">
                        Hold the barcode flat inside the green brackets, or click{' '}
                        <strong>Snap &amp; Deep-Scan</strong> on a still frame. If your webcam blurs
                        the barcode, click <strong>Read Label Instead</strong> to analyze the text.
                      </p>
                    </>
                  ) : (
                    <div className="scanner-placeholder">
                      <div className="scan-graphic">
                        <ScanLine size={46} />
                        <span />
                      </div>
                      <b>Ready when you are</b>
                      <p>Allow camera access to scan EAN-13, EAN-8, UPC-A, or upload a barcode photo.</p>
                      <div className="scanner-btn-row">
                        <button className="primary" onClick={() => setCameraOn(true)}>
                          <Camera size={16} /> Open camera
                        </button>
                        <label className="secondary upload-btn">
                          <Upload size={15} /> Scan image
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) scanBarcodeFromImage(f);
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {failedBarcodeFile && (
                    <div className="xray-fallback-banner">
                      <span>No barcode found in your photo — want to read the label text instead?</span>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          const f = failedBarcodeFile;
                          setFailedBarcodeFile(null);
                          setScanMode('label');
                          runOcr(f);
                        }}
                      >
                        <Sparkles size={14} /> Analyze with Label X-Ray (OCR)
                      </button>
                    </div>
                  )}

                  {lastDecodedCode && (
                    <div className="inline-message">
                      <ScanLine size={15} />
                      <span>
                        Last decoded barcode: <strong>{lastDecodedCode}</strong> (decode succeeded;
                        verify catalogue match below).
                      </span>
                    </div>
                  )}

                  <div className="or-line">
                    <span />
                    OR
                    <span />
                  </div>

                  <label className="field-label">Enter barcode number</label>
                  <div className="input-row">
                    <input
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !busy && barcode.trim()) {
                          e.preventDefault();
                          handleLookup();
                        }
                      }}
                      placeholder="e.g. 8901058001235"
                      inputMode="numeric"
                    />
                    <button
                      className="primary"
                      disabled={busy || !barcode.trim()}
                      onClick={() => handleLookup()}
                    >
                      {busy ? 'Checking…' : 'Look up'}
                    </button>
                  </div>

                  <p className="helper">
                    Tip: Test with demo barcodes below, or open the{' '}
                    <a
                      href="/test-barcodes/"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-link"
                    >
                      printable test barcode sheet <ExternalLink size={11} />
                    </a>{' '}
                    on another screen.
                  </p>
                  <div className="demo-codes">
                    {demoProducts.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          setBarcode(p.barcode);
                          handleLookup(p.barcode);
                        }}
                      >
                        {p.barcode} ({p.name})
                      </button>
                    ))}
                  </div>

                  <div className="or-line">
                    <span />
                    OR SEARCH {catalogSummary.totalItems} INDIAN SKUS
                    <span />
                  </div>

                  <label className="field-label">
                    Search Indian packaged foods by name or brand (when barcode is unlisted)
                  </label>
                  <div className="input-row">
                    <input
                      value={catalogQuery}
                      onChange={(e) => setCatalogQuery(e.target.value)}
                      placeholder="e.g. Hide & Seek, Britannia, Dark Fantasy, Maggi, Chips…"
                    />
                    <span className="search-badge">
                      <Search size={14} /> {catalogResults.length}
                    </span>
                  </div>

                  {catalogResults.length > 0 && (
                    <div className="catalog-results">
                      {catalogResults.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="catalog-result-row"
                          onClick={() => {
                            setProducts((prev) => [
                              item,
                              ...prev.filter((p) => p.id !== item.id),
                            ]);
                            setSelected(item);
                          }}
                        >
                          <div>
                            <b>{item.name}</b>
                            <small>
                              {item.brand} · {item.category}
                            </small>
                          </div>
                          <ChevronRight size={15} />
                        </button>
                      ))}
                    </div>
                  )}

                  <button className="manual-toggle" onClick={() => setShowManual((v) => !v)}>
                    {showManual
                      ? 'Hide manual entry'
                      : 'Can’t scan or find it? Add product details manually'}{' '}
                    <ChevronRight size={14} />
                  </button>

                  {showManual && !selected && (
                    <div className="manual-entry">
                      <b>Add an unverified product</b>
                      <p>
                        Enter what you can read from the pack. Missing nutrition stays unknown —
                        Swadwise will not guess.
                      </p>
                      <label className="field-label">
                        Product name
                        <input
                          value={manualName}
                          onChange={(e) => setManualName(e.target.value)}
                          placeholder="e.g. Roasted millet snack"
                        />
                      </label>
                      <label className="field-label">
                        Brand (optional)
                        <input
                          value={manualBrand}
                          onChange={(e) => setManualBrand(e.target.value)}
                          placeholder="Brand name"
                        />
                      </label>
                      <label className="field-label">
                        Category
                        <select
                          value={manualCategory}
                          onChange={(e) => setManualCategory(e.target.value)}
                        >
                          <option>Packaged food</option>
                          <option>Snacks</option>
                          <option>Breakfast</option>
                          <option>Beverages</option>
                          <option>Biscuits</option>
                          <option>Dairy</option>
                          <option>Other</option>
                        </select>
                      </label>
                      <label className="field-label">
                        Ingredients (optional)
                        <textarea
                          value={manualIngredients}
                          onChange={(e) => setManualIngredients(e.target.value)}
                          placeholder="Copy ingredients from the label"
                        />
                      </label>
                      <button
                        className="primary"
                        onClick={() => saveManualProduct(false)}
                        disabled={!manualName.trim()}
                      >
                        Save as unverified product
                      </button>
                    </div>
                  )}

                  {message && (
                    <div className={`inline-message ${messageTone}`} role={messageTone === 'error' ? 'alert' : 'status'}>
                      {messageTone === 'error' ? (
                        <AlertTriangle size={15} />
                      ) : messageTone === 'success' ? (
                        <Check size={15} />
                      ) : (
                        <CircleHelp size={15} />
                      )}
                      <span>{message}</span>
                    </div>
                  )}
                </div>

                <div className="side-note">
                  <div className="note-icon">
                    <ShieldCheck />
                  </div>
                  <h3>We don’t guess.</h3>
                  <p>
                    A barcode match is only a starting point. Always compare the result with the
                    exact product variant and the label in your hand.
                  </p>
                  <div className="note-divider" />
                  <b>3-step verification flow</b>
                  <ol>
                    <li>Barcode decoded from camera, image, or manual entry.</li>
                    <li>Catalogue lookup (local demo, then Open Food Facts).</li>
                    <li>You confirm the exact pack size, flavour, and variant.</li>
                  </ol>
                </div>
              </div>
            ) : (
              <div
                className={
                  ocrText ||
                  manualIngredients ||
                  Object.values(ocrNutrition).some((v) => v !== null) ||
                  manualName ||
                  manualBrand
                    ? 'scan-layout xray-active'
                    : 'scan-layout'
                }
              >
                <div className="panel">
                  <div className="panel-title">
                    <div>
                      <h3>Swadwise Label X-Ray</h3>
                      <p>
                        Smart Vision AI (Gemini / Groq / OpenRouter / Workers AI) with automatic
                        on-device PaddleOCR v5 &amp; Tesseract fallback.
                      </p>
                    </div>
                    <span className="status-chip">{ocrStatusBadge}</span>
                  </div>

                  <div className="ocr-engine-row">
                    <span className="field-label" style={{ margin: 0 }}>
                      OCR engine:
                    </span>
                    <div className="demo-codes">
                      {(
                        [
                          ['auto', 'Smart Hybrid (Auto)'],
                          ['paddle', 'PaddleOCR v5 (On-device)'],
                          ['tesseract', 'Tesseract.js (Offline)'],
                          ['workers-ai', 'Cloud Vision AI'],
                        ] as Array<[OcrEngineChoice | 'workers-ai', string]>
                      ).map(([modeKey, label]) => (
                        <button
                          key={modeKey}
                          type="button"
                          className={ocrMode === modeKey ? 'engine-active' : ''}
                          onClick={() => setOcrMode(modeKey)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {lastLabelFile && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => runOcr(lastLabelFile)}
                      >
                        <RefreshCw size={12} /> Re-run
                      </button>
                    )}
                  </div>

                  <div className={labelPreviewUrl ? 'xray-upload-row' : ''}>
                    {labelPreviewUrl && (
                      <div className="xray-thumb-card">
                        <div className={busy ? 'xray-thumb-frame scanning' : 'xray-thumb-frame'}>
                          <img src={labelPreviewUrl} alt="Uploaded food label preview" />
                          {busy && <span className="xray-optical-beam" />}
                        </div>
                        <div className="xray-thumb-actions">
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={handleRotateAndRescan}
                          >
                            <RefreshCw size={12} /> Rotate 90°
                          </button>
                          <label className="secondary upload-btn">
                            <Camera size={12} /> Replace
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) runOcr(f);
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {!labelPreviewUrl && (
                      <div className="upload-zone">
                        <Upload size={30} />
                        <b>Upload a back-of-pack label photo</b>
                        <p>JPG, PNG or WEBP. Hold flat and keep ingredients &amp; nutrition sharp.</p>
                        <label className="primary upload-btn">
                          <Camera size={16} /> Choose image
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) runOcr(f);
                            }}
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {busy && (
                    <div className="inline-message loading" role="status" aria-live="polite">
                      <Sparkles size={15} />
                      <span>{message || 'Analyzing label…'}</span>
                    </div>
                  )}

                  {(ocrText || manualIngredients || Object.values(ocrNutrition).some((v) => v !== null) || manualName || manualBrand) && (
                    <div className="xray-report">
                      <div className="xray-verdict-banner">
                        <div className="xray-score-ring-wrap">
                          <div
                            className="score-circle"
                            style={{ '--score': `${(xrayScore ?? 0) * 3.6}deg` } as React.CSSProperties}
                          >
                            <div>
                              <b>{xrayScore === null ? '—' : xrayScore}</b>
                              <small>{xrayScore === null ? '' : '/100'}</small>
                            </div>
                          </div>
                          <div>
                            <span className="xray-eyebrow">SIMPLE VERDICT (PROTOTYPE GUIDE)</span>
                            <h3>{scoreLabel(xrayScore)}</h3>
                            <p>
                              {xrayScore === null
                                ? 'Some nutrition numbers are missing — check what we did find below.'
                                : xrayScore >= 75
                                  ? 'Balanced numbers overall. Still check ingredients below.'
                                  : xrayScore >= 50
                                    ? 'Okay occasionally — watch the highlighted items below.'
                                    : 'Best enjoyed in small amounts — high in sugar, salt, or saturated fat.'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="xray-listen-btn"
                          onClick={() =>
                            speakSummary(
                              {
                                id: 'xray-preview',
                                barcode: '',
                                name: manualName.trim() || manualBrand.trim() || 'This food packet',
                                brand: manualBrand.trim(),
                                category: mlInsights?.predictedCategory || 'Packaged food',
                                size: '100 g',
                                score: xrayScore,
                                scoreLabel: scoreLabel(xrayScore),
                                ingredients: xrayIngredientsList,
                                nutrition: ocrNutrition,
                                allergens: ocrAllergens,
                                flags: [],
                                source: ocrStatusBadge,
                                confidence: 'partial',
                                updated: 'Now',
                              },
                              xrayScore,
                              language
                            )
                          }
                        >
                          <Volume2 size={17} /> Listen ({language === 'hi' ? 'हिन्दी' : 'English'})
                        </button>
                      </div>

                      <div className="xray-header">
                        <div className="xray-title-inputs">
                          <label className="xray-input-label">
                            Product name
                            <input
                              className="xray-name-input"
                              value={manualName}
                              onChange={(e) => setManualName(e.target.value)}
                              placeholder="Enter product name (e.g. Kurkure Masala Munch)"
                            />
                          </label>
                          <label className="xray-input-label">
                            Brand
                            <input
                              className="xray-brand-input"
                              value={manualBrand}
                              onChange={(e) => setManualBrand(e.target.value)}
                              placeholder="Brand (optional)"
                            />
                          </label>
                        </div>
                        {mlInsights && mlInsights.categoryConfidence >= 45 && (
                          <span className="xray-cat-pill">
                            <Sparkles size={13} /> {mlInsights.predictedCategory} ({mlInsights.categoryConfidence}% match)
                          </span>
                        )}
                      </div>

                      <div
                        className={
                          xrayTakeaways.length > 0 || ocrAllergens.length > 0
                            ? 'xray-columns'
                            : 'xray-single-col'
                        }
                      >
                        {(xrayTakeaways.length > 0 || ocrAllergens.length > 0) && (
                          <div className="xray-col-main">
                            {xrayTakeaways.length > 0 && (
                              <div className="xray-takeaways">
                                <div className="xray-section-label">IN SIMPLE WORDS (PER 100 G)</div>
                                <div className="xray-takeaway-list">
                                  {xrayTakeaways.map((item, idx) => (
                                    <div key={idx} className={`xray-takeaway ${item.tone}`}>
                                      <span className={`xray-badge-pill ${item.tone}`}>
                                        {item.tone === 'high'
                                          ? 'Watch out'
                                          : item.tone === 'med'
                                            ? 'Moderate'
                                            : item.tone === 'good'
                                              ? 'Good'
                                              : 'Made of'}
                                      </span>
                                      <div>
                                        <b>{item.headline}</b>
                                        <p>{item.detail}</p>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {ocrAllergens.length > 0 && (
                              <div className="xray-allergen-box">
                                <ShieldCheck size={18} />
                                <div>
                                  <b>Allergy check: {ocrAllergens.join(' · ')}</b>
                                  <p>
                                    Always read the printed allergen box on the physical packet
                                    before eating.
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="xray-col-side">
                          <div className="xray-section-label">
                            NUTRITION NUMBERS (PER 100 G / 100 ML · TAP TO EDIT)
                          </div>
                          <div className="xray-gauge-grid">
                            {(
                              [
                                ['energy', 'Energy', 'kcal', null, null],
                                ['sugar', 'Total Sugars', 'g', 5, 15],
                                ['satFat', 'Saturated Fat', 'g', 2, 5],
                                ['sodium', 'Sodium (Salt)', 'mg', 120, 400],
                                ['fibre', 'Fibre', 'g', null, null],
                                ['protein', 'Protein', 'g', null, null],
                              ] as Array<[keyof NutritionFacts, string, string, number | null, number | null]>
                            ).map(([key, label, unit, lowT, highT]) => {
                              const val = ocrNutrition[key];
                              const tone =
                                val === null
                                  ? 'muted'
                                  : key === 'fibre' || key === 'protein'
                                    ? val >= 6
                                      ? 'good'
                                      : 'neutral'
                                    : lowT !== null && highT !== null
                                      ? val >= highT
                                        ? 'high'
                                        : val <= lowT
                                          ? 'good'
                                          : 'med'
                                      : 'neutral';
                              const statusWord =
                                val === null
                                  ? 'Not listed'
                                  : tone === 'high'
                                    ? 'High'
                                    : tone === 'med'
                                      ? 'Moderate'
                                      : tone === 'good'
                                        ? 'Good'
                                        : 'Listed';
                              return (
                                <div className={`xray-gauge ${tone}`} key={key}>
                                  <div className="xray-gauge-top">
                                    <small>{label}</small>
                                    <span className={`xray-level-tag ${tone}`}>{statusWord}</span>
                                  </div>
                                  <div className="xray-gauge-val">
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      placeholder="—"
                                      value={val ?? ''}
                                      onChange={(e) => {
                                        const raw = e.target.value.trim();
                                        const num = raw === '' ? null : Number(raw);
                                        setOcrNutrition((prev) => ({
                                          ...prev,
                                          [key]: num !== null && Number.isFinite(num) ? num : null,
                                        }));
                                      }}
                                    />
                                    <em>{val === null ? 'Not on label' : unit}</em>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {xrayIngredientsList.length > 0 && (
                            <div className="xray-ingredients-card">
                              <div className="xray-section-label">
                                MAIN INGREDIENTS (HEAVIEST FIRST)
                              </div>
                              <div className="xray-top3">
                                {xrayIngredientsList.slice(0, 3).map((ing, idx) => (
                                  <span key={idx} className="xray-top3-chip">
                                    <b>#{idx + 1}</b> {ing}
                                  </span>
                                ))}
                              </div>
                              {xrayIngredientsList.length > 3 && (
                                <p className="xray-more-ing">
                                  <b>Other ingredients:</b>{' '}
                                  {xrayIngredientsList.slice(3).join(', ')}
                                </p>
                              )}
                            </div>
                          )}

                          {xrayAdditives.length > 0 && (
                            <div className="xray-additives-wrap">
                              <div className="xray-section-label">
                                ADDITIVES &amp; INGREDIENTS EXPLAINED
                              </div>
                              <div className="xray-additive-cards">
                                {xrayAdditives.map((a) => (
                                  <div key={a.id} className="xray-additive-explain">
                                    <b>
                                      <Leaf size={13} /> {a.title} <span>{a.role}</span>
                                    </b>
                                    <p>{language === 'hi' ? a.hi : a.en}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="xray-actions-row">
                        <button
                          type="button"
                          className="primary xray-save-btn"
                          disabled={!(manualName.trim() || manualBrand.trim())}
                          onClick={() => saveManualProduct(true)}
                        >
                          <Check size={16} /> Save &amp; Open Full Report
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setShowRawOcr((v) => !v)}
                        >
                          {showRawOcr ? 'Hide raw OCR text' : 'Edit raw text & ingredients'}
                        </button>
                      </div>
                    </div>
                  )}

                  {(showRawOcr || !lastLabelFile) && (
                    <div className="xray-raw-drawer">
                      <label className="field-label" style={{ marginTop: 10 }}>
                        Raw extracted text (editable — paste or fix label text)
                      </label>
                      <textarea
                        className="ocr-text"
                        value={ocrText}
                        onChange={(e) => applyOcrParsing(e.target.value)}
                        placeholder="Paste or edit food label text here (e.g. Ingredients: Whole wheat flour, Sugar... Energy: 468 kcal...)"
                      />
                      <label className="field-label" style={{ marginTop: 8 }}>
                        Ingredients list (comma-separated, editable)
                        <textarea
                          className="ocr-text"
                          style={{ minHeight: 65, marginTop: 4 }}
                          value={manualIngredients}
                          onChange={(e) => setManualIngredients(e.target.value)}
                          placeholder="Ingredients extracted from label"
                        />
                      </label>
                    </div>
                  )}

                  {ocrNotes.length > 0 && (
                    <div className="inline-message">
                      <CircleHelp size={15} />
                      <span>{ocrNotes.join(' ')}</span>
                    </div>
                  )}

                  {message && !busy && (
                    <div className={`inline-message ${messageTone}`} role={messageTone === 'error' ? 'alert' : 'status'}>
                      {messageTone === 'error' ? (
                        <AlertTriangle size={15} />
                      ) : messageTone === 'success' ? (
                        <Check size={15} />
                      ) : (
                        <CircleHelp size={15} />
                      )}
                      <span>{message}</span>
                    </div>
                  )}
                </div>

                <div className="side-note">
                  <div className="note-icon">
                    <Camera />
                  </div>
                  <h3>Capture the whole panel.</h3>
                  <p>
                    Take separate photos if the ingredients and nutrition table are on different
                    sides.
                  </p>
                  <div className="note-divider" />
                  <b>Photo checklist</b>
                  <ol>
                    <li>Keep the camera parallel to the label.</li>
                    <li>Avoid glare, shadows and blur.</li>
                    <li>Include units and serving-size headings.</li>
                  </ol>
                </div>
              </div>
            )}

            {selected && (
              <ProductDetail
                product={selected}
                prefs={prefs}
                language={language}
                onSelectProduct={(next) => {
                  setProducts((prev) => [next, ...prev.filter((x) => x.id !== next.id)]);
                  setSelected(next);
                }}
                onConfirmVariant={() => confirmProductVariant(selected.id)}
                onAdd={() => addBasket(selected)}
                onClose={() => setSelected(null)}
              />
            )}
            <div className="disclaimer">
              Prototype data is for product-literacy testing only. It is not medical advice or an
              official FSSAI grade.
            </div>
          </div>
        )}

        {screen === 'basket' && (
          <div key="basket" className="page">
            <div className="page-intro">
              <span className="eyebrow">SMART BASKET INTELLIGENCE</span>
              <h1>See the bigger picture.</h1>
              <p>Understand your grocery basket as a whole — with explicitly added products only.</p>
            </div>
            <div className="basket-layout">
              <div className="panel basket-panel">
                <div className="panel-title">
                  <div>
                    <h3>
                      Your basket <span className="count-pill">{basketProducts.length} items</span>
                    </h3>
                    <p>Saved locally on this device · Add products from a scan result.</p>
                  </div>
                  <button className="text-button" onClick={() => setBasket([])}>
                    Clear basket
                  </button>
                </div>

                {basketProducts.length ? (
                  basketProducts.map((p) => {
                    const effScore = getEffectiveScore(p);
                    return (
                      <div className="basket-row" key={p.id}>
                        <div className="product-thumb">
                          {p.category === 'Snacks'
                            ? '🥜'
                            : p.category === 'Breakfast'
                              ? '🌾'
                              : '🥣'}
                        </div>
                        <div className="basket-info">
                          <b>
                            {p.name}{' '}
                            {!p.variantConfirmed && (
                              <span className="unconfirmed-pill">Confirm pack</span>
                            )}
                          </b>
                          <small>
                            {p.brand} · {p.size}
                          </small>
                          <span className="mini-score">
                            {effScore === null
                              ? 'Score unavailable (incomplete data)'
                              : `Swadwise score: ${effScore}/100`}
                          </span>
                        </div>
                        <button
                          className="remove"
                          aria-label={`Remove ${p.name}`}
                          onClick={() => setBasket((v) => v.filter((x) => x !== p.id))}
                        >
                          <Minus size={16} />
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <div className="empty-state">
                    <ShoppingBasket size={30} />
                    <b>Your basket is empty</b>
                    <p>Scan a product and add it here to begin.</p>
                    <button className="primary" onClick={() => openScan('barcode')}>
                      Scan a product
                    </button>
                  </div>
                )}
                <button className="add-more" onClick={() => openScan('barcode')}>
                  <Plus size={16} /> Add another product
                </button>
              </div>

              <div className="basket-summary">
                <div className="summary-head">
                  <span className="eyebrow">BASKET SNAPSHOT</span>
                  <h3>What stands out</h3>
                </div>
                {basketProducts.length ? (
                  <>
                    <div className="summary-stat">
                      <span>Average demo score</span>
                      <b>
                        {basketAverage === null ? '—' : basketAverage}
                        <small>{basketAverage === null ? '' : '/100'}</small>
                      </b>
                    </div>
                    <div className="bar-track">
                      <i style={{ width: `${basketAverage ?? 0}%` }} />
                    </div>

                    {basketHighlights.highSugarOrSodium.length > 0 && (
                      <div className="insight-item">
                        <span className="insight-icon yellow">
                          <Flame size={16} />
                        </span>
                        <div>
                          <b>Watch added sugar and sodium</b>
                          <p>
                            Check labels on:{' '}
                            {basketHighlights.highSugarOrSodium.map((p) => p.name).join(', ')}.
                          </p>
                        </div>
                      </div>
                    )}

                    {basketHighlights.fibreRich.length > 0 && (
                      <div className="insight-item">
                        <span className="insight-icon green">
                          <Sprout size={16} />
                        </span>
                        <div>
                          <b>Fibre-rich choices</b>
                          <p>
                            {basketHighlights.fibreRich.map((p) => p.name).join(', ')} contribute
                            higher fibre per 100 g.
                          </p>
                        </div>
                      </div>
                    )}

                    {basketHighlights.unconfirmedCount > 0 && (
                      <div className="insight-item">
                        <span className="insight-icon yellow">
                          <ShieldCheck size={16} />
                        </span>
                        <div>
                          <b>{basketHighlights.unconfirmedCount} pack(s) unconfirmed</b>
                          <p>
                            Open each item to confirm flavour, pack size, and label version on hand.
                          </p>
                        </div>
                      </div>
                    )}

                    {basketHighlights.missingScoreCount > 0 && (
                      <div className="insight-item">
                        <span className="insight-icon yellow">
                          <CircleHelp size={16} />
                        </span>
                        <div>
                          <b>{basketHighlights.missingScoreCount} item(s) missing complete nutrition</b>
                          <p>Incomplete items are excluded from the average instead of assumed healthy.</p>
                        </div>
                      </div>
                    )}

                    <div className="summary-foot">
                      Only products with complete required nutrition values contribute to this
                      average. Missing values are never treated as zero.
                    </div>
                  </>
                ) : (
                  <p className="empty-copy">Add a few products to see basket-level insights.</p>
                )}
              </div>
            </div>
            <div className="disclaimer">
              Basket insights are illustrative and based on available records. They are not a
              dietary prescription.
            </div>
          </div>
        )}

        {screen === 'insights' && (
          <div key="insights" className="page">
            <div className="page-intro">
              <span className="eyebrow">PERSONAL FOOD LENS</span>
              <h1>Your priorities. Your way.</h1>
              <p>
                Choose what matters to you. Your preferences add context — they do not change a
                product’s universal score.
              </p>
            </div>
            <div className="preferences-layout">
              <div className="panel preferences-panel">
                <div className="panel-title">
                  <div>
                    <h3>What would you like to focus on?</h3>
                    <p>You can change these any time.</p>
                  </div>
                  <span className="status-chip">PERSONAL SETTINGS</span>
                </div>
                <div className="pref-group">
                  <b>Nutrition priorities</b>
                  <p>Choose the things you want to pay more attention to.</p>
                  <div className="pref-options">
                    {[
                      'Lower added sugar',
                      'Lower sodium',
                      'More fibre',
                      'More protein',
                      'Lower saturated fat',
                      'Balanced everyday choices',
                    ].map((x) => (
                      <button
                        key={x}
                        className={prefs.includes(x) ? 'pref-option chosen' : 'pref-option'}
                        onClick={() =>
                          setPrefs((v) => (v.includes(x) ? v.filter((a) => a !== x) : [...v, x]))
                        }
                      >
                        {prefs.includes(x) ? <Check size={15} /> : <Plus size={15} />} {x}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pref-group">
                  <b>Ingredient preferences</b>
                  <p>Tell Swadwise what you prefer to avoid.</p>
                  <div className="pref-options">
                    {['Palm oil', 'Artificial sweeteners', 'Added colours', 'Gelatin'].map((x) => (
                      <button
                        key={x}
                        className={prefs.includes(x) ? 'pref-option chosen' : 'pref-option'}
                        onClick={() =>
                          setPrefs((v) => (v.includes(x) ? v.filter((a) => a !== x) : [...v, x]))
                        }
                      >
                        {prefs.includes(x) ? <Check size={15} /> : <Plus size={15} />} {x}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  className="primary"
                  onClick={() => notify('Your food lens has been updated on this device.', 'success')}
                >
                  Save my food lens
                </button>
                {message && (
                  <p className="success-note">
                    <Check size={14} />
                    {message}
                  </p>
                )}
              </div>
              <div className="lens-aside">
                <div className="lens-illustration">
                  <Heart size={34} />
                  <span>
                    Made for
                    <br />
                    your choices
                  </span>
                </div>
                <h3>A lens, not a label.</h3>
                <p>
                  Your food lens highlights products that may better fit your preferences. It does
                  not diagnose, prescribe or decide what is safe for you.
                </p>
                <div className="note-divider" />
                <p className="small-muted">
                  Allergen declarations can be incomplete or inaccurate. Never rely on this
                  prototype to determine whether a food is safe for an allergy.
                </p>
              </div>
            </div>
          </div>
        )}

        {screen === 'alerts' && (
          <div key="alerts" className="page">
            <div className="page-intro">
              <span className="eyebrow">SMART ALERTS</span>
              <h1>Helpful nudges, not noise.</h1>
              <p>Important product information and changes worth checking.</p>
            </div>
            <div className="alerts-list">
              <AlertItem
                icon={<ShieldCheck />}
                type="Important information"
                title="Always verify allergen statements"
                text="Packaged food labels and manufacturing conditions can change. Read the exact pack every time."
                time="Safety reminder"
                tone="red"
              />
              <AlertItem
                icon={<Activity />}
                type="Food lens"
                title="A quick look at added sugar"
                text="Some drinks and biscuits in your recent scans list added sugar in their ingredients."
                time="Based on demo scans"
                tone="yellow"
              />
              <AlertItem
                icon={<Sparkles />}
                type="Product data"
                title="Check product variant before comparing"
                text="Pack size, flavour and formulation can differ even when products share a brand name."
                time="Product matching tip"
                tone="green"
              />
            </div>
            <div className="disclaimer">
              Alerts are educational reminders in this prototype, not live recall or safety
              notifications.
            </div>
          </div>
        )}

        {screen === 'profile' && (
          <div key="profile" className="page">
            <div className="page-intro">
              <span className="eyebrow">YOUR ACCOUNT</span>
              <h1>Settings & preferences.</h1>
              <p>Your basket and preferences are saved locally on this device.</p>
            </div>
            <div className="panel settings-panel">
              <div className="settings-user">
                <div className="avatar large">S</div>
                <div>
                  <b>Swadwise explorer</b>
                  <p>Guest prototype · No account required</p>
                </div>
              </div>
              <div className="settings-row">
                <div>
                  <b>App language</b>
                  <small>Choose your preferred language</small>
                </div>
                <button
                  className="language"
                  onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
                >
                  {language === 'en' ? 'English' : 'हिन्दी'} <ChevronRight size={14} />
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <b>My food lens</b>
                  <small>{prefs.length} preferences selected</small>
                </div>
                <button className="text-button" onClick={() => setScreen('insights')}>
                  Edit <ArrowRight size={14} />
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <b>Data & trust</b>
                  <small>Demo catalogue, Open Food Facts lookup, and on-device OCR details</small>
                </div>
                <span className="small-muted">See the process/ folder in the project files</span>
              </div>
            </div>
            <div className="disclaimer">Swadwise prototype · Version 0.1.0</div>
          </div>
        )}

        <footer className="footer">
          <span>© 2026 Swadwise</span>
          <span>Understand your food. Choose wisely.</span>
          <span>Prototype build 0.1</span>
        </footer>
      </main>

      <nav className="mobile-nav">
        {nav.map((n) => (
          <button
            key={n.id}
            className={screen === n.id ? 'active' : ''}
            onClick={() => {
              setScreen(n.id);
              setSelected(null);
            }}
          >
            <n.icon size={19} />
            <small>{n.label}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="stat-card">
      <div className="stat-icon">{icon}</div>
      <span>{label}</span>
      <b>{value}</b>
      <small>{sub}</small>
    </div>
  );
}

function Action({
  icon,
  title,
  desc,
  onClick,
  color,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
  color: string;
}) {
  return (
    <button className="action-card" onClick={onClick}>
      <span className={`action-icon ${color}`}>{icon}</span>
      <b>{title}</b>
      <p>{desc}</p>
      <span className="action-arrow">
        <ArrowRight size={16} />
      </span>
    </button>
  );
}

function ProductRow({ p, onClick }: { p: Product; onClick: () => void }) {
  const score = getEffectiveScore(p);
  return (
    <button className="recent-row" onClick={onClick}>
      <div className="product-thumb">
        {p.category === 'Snacks' ? '🥨' : p.category === 'Breakfast' ? '🌾' : '🥣'}
      </div>
      <div className="recent-info">
        <b>{p.name}</b>
        <small>
          {p.brand} · {p.size}
        </small>
      </div>
      <div className="recent-score">
        <b>{score === null ? '—' : score}</b>
        <small>{score === null ? 'No score' : '/ 100'}</small>
      </div>
      <ChevronRight size={17} />
    </button>
  );
}

function speakSummary(p: Product, score: number | null, language: 'en' | 'hi') {
  if (!('speechSynthesis' in window)) {
    alert('Text-to-speech is not available in this browser.');
    return;
  }
  const summary =
    language === 'hi'
      ? `${p.name}. ${
          score === null
            ? 'पर्याप्त पोषण डेटा उपलब्ध नहीं है।'
            : 'स्वाडवाइज़ प्रोटोटाइप स्कोर ' + score + ' में से 100 है।'
        } यह आधिकारिक एफएसएसएआई रेटिंग नहीं है। सामग्री और एलर्जी की जानकारी पैकेट से जांचें।`
      : `${p.name}. ${
          score === null
            ? 'There is not enough nutrition data to calculate a score.'
            : `The Swadwise prototype score is ${score} out of 100.`
        } This is not an official FSSAI rating. Please check the ingredient and allergen information on the physical pack.`;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(summary);
    utterance.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore blocked speech synthesis errors in restricted webviews.
  }
}

function ProductDetail({
  product: p,
  prefs,
  language,
  onSelectProduct,
  onConfirmVariant,
  onAdd,
  onClose,
}: {
  product: Product;
  prefs: string[];
  language: 'en' | 'hi';
  onSelectProduct: (next: Product) => void;
  onConfirmVariant: () => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const score = getEffectiveScore(p);
  const [tab, setTab] = useState<'overview' | 'ingredients' | 'nutrition'>('overview');
  const additiveInsights = useMemo(() => explainIngredients(p.ingredients), [p.ingredients]);
  const mlInsight = useMemo(
    () =>
      p.ingredients.length
        ? predictProductInsights(p.name, p.brand, p.ingredients.join(', '))
        : null,
    [p.name, p.brand, p.ingredients]
  );
  const categoryBenchmark = useMemo(() => getCategoryBenchmark(p.category), [p.category]);
  const swaps = useMemo(() => findHealthierSwaps(p, 3), [p]);

  const ingredientBlob = p.ingredients.join(' ').toLowerCase();
  const preferenceFlags = prefs.filter((x) => {
    const low = x.toLowerCase();
    if (low.includes('sugar') && p.nutrition.sugar !== null && p.nutrition.sugar > 8) return true;
    if (low.includes('sodium') && p.nutrition.sodium !== null && p.nutrition.sodium > 400) return true;
    if (low.includes('saturated fat') && p.nutrition.satFat !== null && p.nutrition.satFat > 4)
      return true;
    if (low.includes('fibre') && p.nutrition.fibre !== null && p.nutrition.fibre < 3) return true;
    if (low.includes('palm oil') && /palm/i.test(ingredientBlob)) return true;
    if (low.includes('sweetener') && /(aspartame|sucralose|acesulfame|stevia|saccharin)/i.test(ingredientBlob))
      return true;
    if (low.includes('colour') && /(colour|color|ins\s*1\d\d)/i.test(ingredientBlob)) return true;
    if (low.includes('gelatin') && /gelatin/i.test(ingredientBlob)) return true;
    return false;
  });

  return (
    <div className="detail-overlay">
      <div className="detail-card">
        <button className="detail-close" onClick={onClose}>
          <X size={18} />
        </button>
        <div className="detail-top">
          <div className="detail-product-icon">
            {p.category === 'Snacks' ? '🥨' : p.category === 'Breakfast' ? '🌾' : '🥤'}
          </div>
          <div>
            <span className="eyebrow">
              {p.category.toUpperCase()} · {p.size}
            </span>
            <h2>{p.name}</h2>
            <p>
              {p.brand} · Barcode: {p.barcode}
            </p>
          </div>
        </div>

        <div className="score-panel">
          <div
            className="score-circle"
            style={{ '--score': `${(score ?? 0) * 3.6}deg` } as React.CSSProperties}
          >
            <div>
              <b>{score === null ? '—' : score}</b>
              <small>{score === null ? '' : '/100'}</small>
            </div>
          </div>
          <div>
            <span className="eyebrow">SWADWISE PROTOTYPE SCORE</span>
            <h3>{typeof p.score === 'number' ? p.scoreLabel : scoreLabel(score)}</h3>
            <p>
              A prototype nutrition heuristic based on available values. Not an official FSSAI grade
              or medical advice.
            </p>
          </div>
        </div>

        <div className="data-confidence">
          <ShieldCheck size={16} />
          <div>
            <b>
              {p.confidence === 'verified'
                ? 'Verified demo record'
                : p.confidence === 'partial'
                  ? 'Partial / unverified product data'
                  : 'Demo catalogue record'}
            </b>
            <small>
              Source: {p.source} · Match: {p.matchType || 'prototype-catalogue'} · Updated:{' '}
              {p.updated}
            </small>
          </div>
        </div>

        <div className="variant-confirm-box">
          <div>
            <b>
              {p.variantConfirmed
                ? 'Exact pack & variant confirmed by you'
                : 'Barcode matched — confirm exact pack on hand'}
            </b>
            <small>
              Check product name, flavour, pack size ({p.size}), and ingredients against the physical
              pack.
            </small>
          </div>
          {p.variantConfirmed ? (
            <span className="confirmed-chip">
              <Check size={13} /> Confirmed
            </span>
          ) : (
            <button className="secondary" onClick={onConfirmVariant}>
              Confirm pack
            </button>
          )}
        </div>

        <div className="detail-tabs">
          <button
            className={tab === 'overview' ? 'active' : ''}
            onClick={() => setTab('overview')}
          >
            Overview
          </button>
          <button
            className={tab === 'ingredients' ? 'active' : ''}
            onClick={() => setTab('ingredients')}
          >
            Ingredients
          </button>
          <button
            className={tab === 'nutrition' ? 'active' : ''}
            onClick={() => setTab('nutrition')}
          >
            Nutrition
          </button>
        </div>

        {tab === 'overview' && (
          <div key="overview" className="detail-content">
            <h4>What stands out</h4>
            <div className="flag-list">
              {(p.flags.length
                ? p.flags
                : ['Review the ingredient list and nutrition values']
              ).map((f) => (
                <span className="flag" key={f}>
                  <Leaf size={13} />
                  {f}
                </span>
              ))}
            </div>
            {preferenceFlags.length > 0 && (
              <div className="personal-flag">
                <Heart size={15} />
                <span>
                  <b>Your food lens:</b> {preferenceFlags.join(', ')} may be worth checking.
                </span>
              </div>
            )}
            <h4>Allergen declaration</h4>
            <p>
              {p.allergens.length
                ? p.allergens.join(' · ')
                : 'No allergen declaration listed in this record. This does not guarantee allergen-free status.'}
            </p>
            {swaps.length > 0 && (
              <div className="swaps-box">
                <h4>Better Indian options in {p.category}</h4>
                <div className="swaps-list">
                  {swaps.map((s) => {
                    const sScore = getEffectiveScore(s);
                    return (
                      <button
                        type="button"
                        key={s.id}
                        className="swap-card"
                        onClick={() => onSelectProduct(s)}
                      >
                        <div>
                          <b>{s.name}</b>
                          <small>{s.brand}</small>
                        </div>
                        <span className="swap-score">
                          {sScore === null ? '—' : `${sScore}/100`} <ChevronRight size={13} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'ingredients' && (
          <div key="ingredients" className="detail-content">
            <h4>Ingredient list</h4>
            {p.ingredients.length ? (
              <ol className="ingredient-list">
                {p.ingredients.map((i, n) => (
                  <li key={n}>{i}</li>
                ))}
              </ol>
            ) : (
              <p>Ingredient data unavailable. Check the physical pack.</p>
            )}
            {additiveInsights.length > 0 && (
              <div className="additive-list">
                <h4>Detected Indian additives & key ingredients</h4>
                {additiveInsights.map((item) => (
                  <div className="additive-card" key={item.id}>
                    <b>
                      {item.title} <span>{item.role}</span>
                    </b>
                    <p>{language === 'hi' ? item.hi : item.en}</p>
                  </div>
                ))}
              </div>
            )}
            {mlInsight &&
              (mlInsight.hfssSignals.highSugarProb >= 65 ||
                mlInsight.hfssSignals.highSatFatProb >= 65 ||
                mlInsight.hfssSignals.highSodiumProb >= 65) && (
                <div className="ml-advisory">
                  <b>Trained ingredient-pattern advisory</b>
                  <small>
                    Based on 852 Indian SKUs, this ingredient mix frequently aligns with:
                    {mlInsight.hfssSignals.highSugarProb >= 65
                      ? ` >10 g sugar/100g (${mlInsight.hfssSignals.highSugarProb}%)`
                      : ''}
                    {mlInsight.hfssSignals.highSatFatProb >= 65
                      ? ` >4 g sat fat/100g (${mlInsight.hfssSignals.highSatFatProb}%)`
                      : ''}
                    {mlInsight.hfssSignals.highSodiumProb >= 65
                      ? ` >400 mg sodium/100g (${mlInsight.hfssSignals.highSodiumProb}%)`
                      : ''}
                    . Verify actual numbers in the Nutrition tab or pack.
                  </small>
                </div>
              )}
            <p className="small-muted">
              Ingredient order and wording should be checked against the exact pack.
            </p>
          </div>
        )}

        {tab === 'nutrition' && (
          <div key="nutrition" className="detail-content">
            <h4>Nutrition per 100 g / 100 ml (where supplied)</h4>
            <div className="nutrition-grid">
              {[
                ['Energy', p.nutrition.energy, 'kcal'],
                ['Total sugars', p.nutrition.sugar, 'g'],
                ['Saturated fat', p.nutrition.satFat, 'g'],
                ['Sodium', p.nutrition.sodium, 'mg'],
                ['Fibre', p.nutrition.fibre, 'g'],
                ['Protein', p.nutrition.protein, 'g'],
              ].map(([n, v, u]) => (
                <div key={String(n)}>
                  <small>{n}</small>
                  <b>
                    {v === null ? 'Not available' : v} {v === null ? '' : <em>{u}</em>}
                  </b>
                </div>
              ))}
            </div>
            {categoryBenchmark && (
              <div className="benchmark-box">
                <b>
                  Indian {p.category} dataset reference ({categoryBenchmark.count} SKUs, per 100 g)
                </b>
                <small>
                  Median Sugar: {categoryBenchmark.sugar?.median ?? '—'} g · Median Sat Fat:{' '}
                  {categoryBenchmark.satFat?.median ?? '—'} g · Median Sodium:{' '}
                  {categoryBenchmark.sodium?.median ?? '—'} mg
                </small>
              </div>
            )}
          </div>
        )}

        <div className="detail-actions">
          <button
            className="secondary"
            onClick={() => speakSummary(p, score, (document.documentElement.lang as 'en' | 'hi') || 'en')}
          >
            <Volume2 size={15} /> Read aloud
          </button>
          <button className="primary" onClick={onAdd}>
            <Plus size={16} /> Add to basket
          </button>
          <button className="secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

function AlertItem({
  icon,
  type,
  title,
  text,
  time,
  tone,
}: {
  icon: React.ReactNode;
  type: string;
  title: string;
  text: string;
  time: string;
  tone: string;
}) {
  return (
    <div className="alert-card">
      <span className={`alert-icon ${tone}`}>{icon}</span>
      <div className="alert-body">
        <span className="eyebrow">{type}</span>
        <b>{title}</b>
        <p>{text}</p>
        <small>{time}</small>
      </div>
      <ChevronRight size={17} />
    </div>
  );
}

export default App;
