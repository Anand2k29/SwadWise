export type AdditiveExplanation = {
  id: string;
  title: string;
  role: string;
  en: string;
  hi: string;
  pattern: RegExp;
};

const INDIAN_ADDITIVE_RULES: AdditiveExplanation[] = [
  {
    id: 'ins-500-503',
    title: 'Raising Agents (INS 500 / INS 503)',
    role: 'Leavening / texture',
    en: 'Sodium & ammonium carbonates commonly used in Indian biscuits and baked snacks for crispness.',
    hi: 'बिस्कुट और बेक्ड स्नैक्स को कुरकुरा बनाने के लिए उपयोग होने वाले राइजिंग एजेंट (सोडियम/अमोनियम बाइकार्बोनेट)।',
    pattern: /\b(?:ins\s*)?(?:500|503)(?:\([ivx]+\))?\b|raising\s*agent/i,
  },
  {
    id: 'ins-322',
    title: 'Emulsifier INS 322 (Soy/Sunflower Lecithin)',
    role: 'Emulsifier',
    en: 'Helps fats and water blend smoothly; commonly soy-derived (check allergen declaration if soy-sensitive).',
    hi: 'तेल और पानी को मिलाए रखने वाला इमल्सीफायर; अक्सर सोया से बनता है (सोया एलर्जी हो तो पैक जांचें)।',
    pattern: /\b(?:ins\s*)?322(?:\([ivx]+\))?\b|lecithin/i,
  },
  {
    id: 'ins-471-472',
    title: 'Mono- & Diglycerides (INS 471 / INS 472e)',
    role: 'Emulsifier / shelf texture',
    en: 'Processed fat-derived emulsifiers used to keep biscuits, cakes, and spreads soft and uniform.',
    hi: 'फैट से बने इमल्सीफायर जो केक, बिस्कुट और स्प्रेड को नरम व एकसमान रखते हैं।',
    pattern: /\b(?:ins\s*)?(?:471|472[a-z]?)\b|mono[-\s]*and\s*di[-\s]*glycerides/i,
  },
  {
    id: 'ins-150',
    title: 'Caramel Colour (INS 150c / INS 150d)',
    role: 'Added food colour',
    en: 'Class III/IV caramel colouring used for brown colour in colas, sauces, and chocolate biscuits.',
    hi: 'कोला, सॉस और चॉकलेट बिस्कुट को गहरा भूरा रंग देने वाला कृत्रिम कैरामेल रंग।',
    pattern: /\b(?:ins\s*)?150[a-d]?\b|caramel\s*colo[u]?r/i,
  },
  {
    id: 'ins-223',
    title: 'Dough Conditioner / Sulphite (INS 223)',
    role: 'Preservative / conditioner',
    en: 'Sodium metabisulphite; used to soften biscuit dough and prevent browning. Sulphite allergen warning applies.',
    hi: 'सोडियम मेटाबाइसल्फाइट; आटे को नरम रखने के लिए उपयोग होता है (सल्फ़ाइट संवेदनशीलता वाले लोग ध्यान दें)।',
    pattern: /\b(?:ins\s*)?22[0-8]\b|metabisulphite|dough\s*conditioner/i,
  },
  {
    id: 'ins-450',
    title: 'Diphosphates (INS 450)',
    role: 'Raising / stabilizer',
    en: 'Phosphate leavening/buffering salt common in baked snacks and instant mixes.',
    hi: 'बेक्ड स्नैक्स और इंस्टेंट मिक्स में उपयोग होने वाला फॉस्फेट स्टेबलाइज़र।',
    pattern: /\b(?:ins\s*)?450(?:\([ivx]+\))?\b|diphosphate/i,
  },
  {
    id: 'sweeteners',
    title: 'Non-Nutritive Sweeteners (INS 955 / 965 / Aspartame)',
    role: 'Sweetener',
    en: 'Low/zero-calorie sweeteners (e.g. sucralose, maltitol, aspartame) used to replace or reduce sugar.',
    hi: 'कम कैलोरी वाले स्वीटनर (जैसे सुक्रालोज़, माल्टिटोल) जो चीनी के विकल्प के रूप में उपयोग होते हैं।',
    pattern: /\b(?:ins\s*)?(?:950|951|955|960|965)\b|sucralose|aspartame|acesulfame|maltitol|stevia/i,
  },
  {
    id: 'hidden-sugars',
    title: 'Refined / Added Sugars (Invert Syrup, Liquid Glucose, Maltodextrin)',
    role: 'Added sugar / fast carbs',
    en: 'Fast-absorbing sweeteners and starch syrups beyond table sugar; check total & added sugars per 100 g.',
    hi: 'सामान्य चीनी के अलावा अतिरिक्त मीठापन/स्टार्च सिरप (इनवर्ट शुगर, लिक्विड ग्लूकोज़, माल्टोडेक्सट्रिन)।',
    pattern: /invert\s*sugar|invert\s*syrup|liquid\s*glucose|maltodextrin|dextrose|high\s*fructose|corn\s*syrup/i,
  },
  {
    id: 'palm-hydrogenated',
    title: 'Palm / Palmolein / Hydrogenated Vegetable Oil',
    role: 'Fat source',
    en: 'Common low-cost packaged-food fats higher in saturated fat (check Saturated Fat & Trans Fat rows).',
    hi: 'पैक्ड फूड में आम तौर पर इस्तेमाल होने वाला तेल/फैट जिसमें सैचुरेटेड फैट अधिक हो सकता है।',
    pattern: /palm\s*oil|palmolein|hydrogenated\s*vegetable|vanaspati|shortening/i,
  },
  {
    id: 'maida',
    title: 'Refined Wheat Flour (Maida)',
    role: 'Refined base grain',
    en: 'Low-fibre refined wheat flour; compare Dietary Fibre and Whole Wheat % on the pack.',
    hi: 'रिफाइंड गेहूं का आटा (मैदा), जिसमें साबुत आटे की तुलना में फाइबर कम होता है।',
    pattern: /\bmaida\b|refined\s*wheat\s*flour/i,
  },
];

export function explainIngredients(ingredients: string[]): AdditiveExplanation[] {
  const joined = ingredients.join(' , ');
  if (!joined.trim()) return [];
  return INDIAN_ADDITIVE_RULES.filter((rule) => rule.pattern.test(joined));
}
