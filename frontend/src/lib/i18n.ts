export type LocalizedCatchUpStrings = {
  quickOverview: string;
  keyHighlights: string;
  decisionsMade: string;
  actionItems: string;
  upcomingPlans: string;
  needsAttention: string;
  familyMoments: string;
  listenToCatchUp: string;
  listenToSection: string;
  askHeading: string;
  askPlaceholder: string;
  askButton: string;
  speakQuestionHint: string;
  allCaughtUpTitle: string;
  noHistoryTitle: string;
  retry: string;
  confirmed: string;
  suggestion: string;
};

const EN: LocalizedCatchUpStrings = {
  quickOverview: "Quick Overview",
  keyHighlights: "Key Highlights",
  decisionsMade: "Decisions Made",
  actionItems: "Action Items",
  upcomingPlans: "Upcoming Plans",
  needsAttention: "Needs Your Attention",
  familyMoments: "Family Moments",
  listenToCatchUp: "Listen to Catch-Up",
  listenToSection: "Listen",
  askHeading: "Ask MyFamily AI",
  askPlaceholder: "Ask anything or tap the mic to speak...",
  askButton: "Ask AI",
  speakQuestionHint: "Tap the microphone to speak your question, then review and send.",
  allCaughtUpTitle: "You're all caught up!",
  noHistoryTitle: "No conversation history yet",
  retry: "Retry",
  confirmed: "Confirmed",
  suggestion: "Suggestion",
};

const MAP: Record<string, LocalizedCatchUpStrings> = {
  "en-IN": EN,
  "te-IN": {
    quickOverview: "త్వరిత అవలోకనం",
    keyHighlights: "ముఖ్య విశేషాలు",
    decisionsMade: "తీసుకున్న నిర్ణయాలు",
    actionItems: "చేయాల్సిన పనులు",
    upcomingPlans: "రాబోయే ప్రణాళికలు",
    needsAttention: "మీ స్పందన అవసరం",
    familyMoments: "కుటుంబ క్షణాలు",
    listenToCatchUp: "క్యాచ్-అప్ వినండి",
    listenToSection: "వినండి",
    askHeading: "మైఫ్యామిలీ AI ను అడగండి",
    askPlaceholder: "ఏదైనా అడగండి లేదా మైక్ నొక్కి మాట్లాడండి...",
    askButton: "అడగండి",
    speakQuestionHint: "మైక్ నొక్కి తెలుగులో మాట్లాడండి, చూసి పంపండి.",
    allCaughtUpTitle: "మీరు అన్నీ చదివేశారు!",
    noHistoryTitle: "ఇంకా సంభాషణలు లేవు",
    retry: "మళ్ళీ ప్రయత్నించండి",
    confirmed: "నిర్ధారించబడింది",
    suggestion: "సూచన",
  },
  "hi-IN": {
    quickOverview: "त्वरित सारांश",
    keyHighlights: "मुख्य बातें",
    decisionsMade: "लिए गए निर्णय",
    actionItems: "जरूरी काम",
    upcomingPlans: "आने वाली योजनाएं",
    needsAttention: "आपका ध्यान चाहिए",
    familyMoments: "परिवार के पल",
    listenToCatchUp: "कैच-अप सुनें",
    listenToSection: "सुनें",
    askHeading: "MyFamily AI से पूछें",
    askPlaceholder: "कुछ भी पूछें या माइक दबाकर बोलें...",
    askButton: "पूछें",
    speakQuestionHint: "माइक दबाकर हिंदी में बोलें, जाँच कर भेजें।",
    allCaughtUpTitle: "आपने सब पढ़ लिया है!",
    noHistoryTitle: "अभी कोई बातचीत नहीं है",
    retry: "फिर से कोशिश करें",
    confirmed: "तय हुआ",
    suggestion: "सुझाव",
  },
  "ta-IN": {
    quickOverview: "விரைவு சுருக்கம்",
    keyHighlights: "முக்கிய அம்சங்கள்",
    decisionsMade: "எடுக்கப்பட்ட முடிவுகள்",
    actionItems: "செய்ய வேண்டியவை",
    upcomingPlans: "வரவிருக்கும் திட்டங்கள்",
    needsAttention: "உங்கள் கவனம் தேவை",
    familyMoments: "குடும்ப தருணங்கள்",
    listenToCatchUp: "கேட்ச்-அப் கேளுங்கள்",
    listenToSection: "கேளுங்கள்",
    askHeading: "MyFamily AI-இடம் கேளுங்கள்",
    askPlaceholder: "எதையும் கேளுங்கள் அல்லது மைக்கில் பேசுங்கள்...",
    askButton: "கேளுங்கள்",
    speakQuestionHint: "மைக்கை அழுத்தி தமிழில் பேசுங்கள்.",
    allCaughtUpTitle: "அனைத்தையும் படித்துவிட்டீர்கள்!",
    noHistoryTitle: "இன்னும் உரையாடல்கள் இல்லை",
    retry: "மீண்டும் முயற்சி செய்",
    confirmed: "உறுதி செய்யப்பட்டது",
    suggestion: "பரிந்துரை",
  },
  "kn-IN": {
    quickOverview: "ತ್ವರಿತ ಸಾರಾಂಶ",
    keyHighlights: "ಮುಖ್ಯ ವಿಷಯಗಳು",
    decisionsMade: "ತೆಗೆದುಕೊಂಡ ನಿರ್ಧಾರಗಳು",
    actionItems: "ಮಾಡಬೇಕಾದ ಕೆಲಸಗಳು",
    upcomingPlans: "ಮುಂದಿನ ಯೋಜನೆಗಳು",
    needsAttention: "ನಿಮ್ಮ ಗಮನ ಬೇಕಿದೆ",
    familyMoments: "ಕುಟುಂಬ ಕ್ಷಣಗಳು",
    listenToCatchUp: "ಕ್ಯಾಚ್-ಅಪ್ ಕೇಳಿ",
    listenToSection: "ಕೇಳಿ",
    askHeading: "MyFamily AI ಕೇಳಿ",
    askPlaceholder: "ಏನಾದರೂ ಕೇಳಿ ಅಥವಾ ಮೈಕ್‌ನಲ್ಲಿ ಮಾತನಾಡಿ...",
    askButton: "ಕೇಳಿ",
    speakQuestionHint: "ಮೈಕ್ ಒತ್ತಿ ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ.",
    allCaughtUpTitle: "ನೀವು ಎಲ್ಲವನ್ನೂ ಓದಿದ್ದೀರಿ!",
    noHistoryTitle: "ಇನ್ನೂ ಸಂಭಾಷಣೆಗಳಿಲ್ಲ",
    retry: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ",
    confirmed: "ದೃಢೀಕರಿಸಲಾಗಿದೆ",
    suggestion: "ಸಲಹೆ",
  },
  "ml-IN": {
    quickOverview: "വേഗത്തിലുള്ള സംഗ്രഹം",
    keyHighlights: "പ്രധാന കാര്യങ്ങൾ",
    decisionsMade: "എടുത്ത തീരുമാനങ്ങൾ",
    actionItems: "ചെയ്യേണ്ട കാര്യങ്ങൾ",
    upcomingPlans: "വരാനിരിക്കുന്ന പദ്ധതികൾ",
    needsAttention: "നിങ്ങളുടെ ശ്രദ്ധ ആവശ്യമാണ്",
    familyMoments: "കുടുംബ നിമിഷങ്ങൾ",
    listenToCatchUp: "ക്യാച്ച്-അപ്പ് കേൾക്കുക",
    listenToSection: "കേൾക്കുക",
    askHeading: "MyFamily AI-യോട് ചോദിക്കുക",
    askPlaceholder: "എന്തെങ്കിലും ചോദിക്കുക അല്ലെങ്കിൽ മൈക്കിൽ സംസാരിക്കുക...",
    askButton: "ചോദിക്കുക",
    speakQuestionHint: "മൈക്ക് അമർത്തി മലയാളത്തിൽ സംസാരിക്കുക.",
    allCaughtUpTitle: "നിങ്ങൾ എല്ലാം വായിച്ചു!",
    noHistoryTitle: "ഇതുവരെ സംഭാഷണങ്ങളില്ല",
    retry: "വീണ്ടും ശ്രമിക്കുക",
    confirmed: "സ്ഥിരീകരിച്ചു",
    suggestion: "നിർദ്ദേശം",
  },
  "bn-IN": {
    quickOverview: "দ্রুত সারসংক্ষেপ",
    keyHighlights: "মূল বিষয়সমূহ",
    decisionsMade: "গৃহীত সিদ্ধান্ত",
    actionItems: "করণীয় কাজ",
    upcomingPlans: "আসন্ন পরিকল্পনা",
    needsAttention: "আপনার মনোযোগ প্রয়োজন",
    familyMoments: "পরিবারের মুহূর্ত",
    listenToCatchUp: "ক্যাচ-আপ শুনুন",
    listenToSection: "শুনুন",
    askHeading: "MyFamily AI-কে জিজ্ঞাসা করুন",
    askPlaceholder: "কিছু জিজ্ঞাসা করুন বা মাইকে বলুন...",
    askButton: "জিজ্ঞাসা করুন",
    speakQuestionHint: "মাইকে ক্লিক করে বাংলায় বলুন।",
    allCaughtUpTitle: "আপনি সব পড়ে নিয়েছেন!",
    noHistoryTitle: "এখনও কোনো কথোপকথন নেই",
    retry: "আবার চেষ্টা করুন",
    confirmed: "নিশ্চিত",
    suggestion: "পরামর্শ",
  },
  "mr-IN": {
    quickOverview: "थोडक्यात आढावा",
    keyHighlights: "मुख्य ठळक बाबी",
    decisionsMade: "घेतलेले निर्णय",
    actionItems: "करायची कामे",
    upcomingPlans: "पुढील योजना",
    needsAttention: "तुमचे लक्ष आवश्यक",
    familyMoments: "कौटुंबिक क्षण",
    listenToCatchUp: "कॅच-अप ऐका",
    listenToSection: "ऐका",
    askHeading: "MyFamily AI ला विचारा",
    askPlaceholder: "काहीही विचारा किंवा माइकवर बोला...",
    askButton: "विचारा",
    speakQuestionHint: "माइक दाबून मराठीत बोला.",
    allCaughtUpTitle: "तुम्ही सर्व वाचले आहे!",
    noHistoryTitle: "अजून संभाषणे नाहीत",
    retry: "पुन्हा प्रयत्न करा",
    confirmed: "निश्चित",
    suggestion: "सूचना",
  },
  "gu-IN": {
    quickOverview: "ઝડપી સારાંશ",
    keyHighlights: "મુખ્ય મુદ્દાઓ",
    decisionsMade: "લીધેલા નિર્ણયો",
    actionItems: "કરવાના કામો",
    upcomingPlans: "આગામી યોજનાઓ",
    needsAttention: "તમારું ધ્યાન જરૂરી",
    familyMoments: "કુટુંબની પળો",
    listenToCatchUp: "કેચ-અપ સાંભળો",
    listenToSection: "સાંભળો",
    askHeading: "MyFamily AI ને પૂછો",
    askPlaceholder: "કંઈપણ પૂછો અથવા માઈક પર બોલો...",
    askButton: "પૂછો",
    speakQuestionHint: "માઈક દબાવીને ગુજરાતીમાં બોલો.",
    allCaughtUpTitle: "તમે બધું વાંચી લીધું છે!",
    noHistoryTitle: "હજી કોઈ વાતચીત નથી",
    retry: "ફરી પ્રયત્ન કરો",
    confirmed: "પાક્કું",
    suggestion: "સૂચન",
  },
  "pa-IN": {
    quickOverview: "ਤੁਰੰਤ ਸਾਰ",
    keyHighlights: "ਮੁੱਖ ਗੱਲਾਂ",
    decisionsMade: "ਲਏ ਫ਼ੈਸਲੇ",
    actionItems: "ਕਰਨ ਵਾਲੇ ਕੰਮ",
    upcomingPlans: "ਆਉਣ ਵਾਲੀਆਂ ਯੋਜਨਾਵਾਂ",
    needsAttention: "ਤੁਹਾਡੇ ਧਿਆਨ ਦੀ ਲੋੜ",
    familyMoments: "ਪਰਿਵਾਰ ਦੇ ਪਲ",
    listenToCatchUp: "ਕੈਚ-ਅੱਪ ਸੁਣੋ",
    listenToSection: "ਸੁਣੋ",
    askHeading: "MyFamily AI ਨੂੰ ਪੁੱਛੋ",
    askPlaceholder: "ਕੁਝ ਵੀ ਪੁੱਛੋ ਜਾਂ ਮਾਈਕ 'ਤੇ ਬੋਲੋ...",
    askButton: "ਪੁੱਛੋ",
    speakQuestionHint: "ਮਾਈਕ ਦਬਾ ਕੇ ਪੰਜਾਬੀ ਵਿੱਚ ਬੋਲੋ।",
    allCaughtUpTitle: "ਤੁਸੀਂ ਸਭ ਪੜ੍ਹ ਲਿਆ ਹੈ!",
    noHistoryTitle: "ਅਜੇ ਕੋਈ ਗੱਲਬਾਤ ਨਹੀਂ ਹੈ",
    retry: "ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ",
    confirmed: "ਪੱਕਾ",
    suggestion: "ਸੁਝਾਅ",
  },
  "od-IN": {
    quickOverview: "ତୁରନ୍ତ ସାରାଂଶ",
    keyHighlights: "ମୁଖ୍ୟ ବିଷୟ",
    decisionsMade: "ନିଆଯାଇଥିବା ନିଷ୍ପତ୍ତି",
    actionItems: "କରିବାର କାମ",
    upcomingPlans: "ଆଗାମୀ ଯୋଜନା",
    needsAttention: "ଆପଣଙ୍କ ଧ୍ୟାନ ଆବଶ୍ୟକ",
    familyMoments: "ପରିବାରର ମୁହୂର୍ତ୍ତ",
    listenToCatchUp: "କ୍ୟାଚ୍-ଅପ୍ ଶୁଣନ୍ତୁ",
    listenToSection: "ଶୁଣନ୍ତୁ",
    askHeading: "MyFamily AI କୁ ପଚାରନ୍ତୁ",
    askPlaceholder: "କିଛି ପଚାରନ୍ତୁ କିମ୍ବା ମାଇକ୍‌ରେ କୁହନ୍ତୁ...",
    askButton: "ପଚାରନ୍ତୁ",
    speakQuestionHint: "ମାଇକ୍ ଦବାଇ ଓଡ଼ିଆରେ କୁହନ୍ତୁ।",
    allCaughtUpTitle: "ଆପଣ ସବୁ ପଢ଼ିସାରିଛନ୍ତି!",
    noHistoryTitle: "ଏପର୍ଯ୍ୟନ୍ତ କୌଣସି କଥାବାର୍ତ୍ତା ନାହିଁ",
    retry: "ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ",
    confirmed: "ନିଶ୍ଚିତ",
    suggestion: "ପରାମର୍ଶ",
  },
};

export function getCatchUpStrings(languageCode: string): LocalizedCatchUpStrings {
  const norm = languageCode === "or-IN" ? "od-IN" : languageCode;
  return MAP[norm] ?? EN;
}

export function getLanguageShortLabel(code: string): string {
  const map: Record<string, string> = {
    "en-IN": "English",
    "te-IN": "తెలుగు",
    "hi-IN": "हिन्दी",
    "ta-IN": "தமிழ்",
    "kn-IN": "ಕನ್ನಡ",
    "ml-IN": "മലയാളം",
    "bn-IN": "বাংলা",
    "mr-IN": "मराठी",
    "gu-IN": "ગુજરાતી",
    "pa-IN": "ਪੰਜਾਬੀ",
    "od-IN": "ଓଡ଼ିଆ",
    "as-IN": "অসমীয়া",
    "ur-IN": "اردو",
  };
  return map[code === "or-IN" ? "od-IN" : code] ?? code;
}

export function detectClientScriptLanguage(text: string): string {
  const stripped = text.replace(/https?:\/\/\S+/gi, "");
  const counts: Record<string, number> = {};
  for (const ch of stripped) {
    const c = ch.charCodeAt(0);
    if (c >= 0x0c00 && c <= 0x0c7f) counts["te-IN"] = (counts["te-IN"] ?? 0) + 1;
    else if (c >= 0x0900 && c <= 0x097f) counts["hi-IN"] = (counts["hi-IN"] ?? 0) + 1;
    else if (c >= 0x0b80 && c <= 0x0bff) counts["ta-IN"] = (counts["ta-IN"] ?? 0) + 1;
    else if (c >= 0x0c80 && c <= 0x0cff) counts["kn-IN"] = (counts["kn-IN"] ?? 0) + 1;
    else if (c >= 0x0d00 && c <= 0x0d7f) counts["ml-IN"] = (counts["ml-IN"] ?? 0) + 1;
    else if (c >= 0x0980 && c <= 0x09ff) counts["bn-IN"] = (counts["bn-IN"] ?? 0) + 1;
    else if (c >= 0x0a80 && c <= 0x0aff) counts["gu-IN"] = (counts["gu-IN"] ?? 0) + 1;
    else if (c >= 0x0a00 && c <= 0x0a7f) counts["pa-IN"] = (counts["pa-IN"] ?? 0) + 1;
    else if (c >= 0x0b00 && c <= 0x0b7f) counts["od-IN"] = (counts["od-IN"] ?? 0) + 1;
    else if (c >= 0x0600 && c <= 0x06ff) counts["ur-IN"] = (counts["ur-IN"] ?? 0) + 1;
    else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) counts["en-IN"] = (counts["en-IN"] ?? 0) + 1;
  }
  const entries = Object.entries(counts);
  if (!entries.length) return "en-IN";
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0][0];
}
