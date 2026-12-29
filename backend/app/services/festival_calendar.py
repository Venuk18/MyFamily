"""
Maintained festival & special occasion calendar (26 entries) with year-specific dates
for moving lunisolar celebrations (2025-2028) and localized greetings/poll suggestions.
"""

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


@dataclass(frozen=True)
class FestivalEntry:
    slug: str
    name: str
    emoji: str
    category: str  # "festival" | "cultural" | "global" | "family_day"
    region: str  # "pan_india" | "south_india" | "north_india" | "global"
    fixed_month_day: tuple[int, int] | None = None
    annual_dates: dict[int, tuple[int, int]] = field(default_factory=dict)
    nth_weekday: tuple[int, int, int] | None = None  # (month, weekday 0=Mon..6=Sun, nth 1-based)
    accent: str = "#d97757"
    poll_question: str = "How should we celebrate together?"
    poll_options: tuple[str, ...] = ("At home together", "Special meal", "Family outing", "Video call celebration")
    activity_ideas: tuple[str, ...] = ("Plan a festive meal", "Share family photos", "Host a quick festival quiz")
    wish_en: str = ""
    wish_te: str | None = None
    wish_hi: str | None = None
    wish_ta: str | None = None
    greeting_en: str = ""
    greeting_te: str | None = None
    greeting_hi: str | None = None
    greeting_ta: str | None = None


def _nth_weekday_of_month(year: int, month: int, weekday: int, nth: int) -> date:
    first = date(year, month, 1)
    delta = (weekday - first.weekday()) % 7
    return first + timedelta(days=delta + (nth - 1) * 7)


# 26 curated festivals and celebrations with verified annual lunisolar dates for 2025-2028
FESTIVAL_CALENDAR: tuple[FestivalEntry, ...] = (
    FestivalEntry(
        slug="new_year",
        name="New Year's Day",
        emoji="🎉",
        category="global",
        region="global",
        fixed_month_day=(1, 1),
        accent="#d97757",
        poll_question="Where should we celebrate New Year?",
        poll_options=("At home", "Restaurant", "Family outing", "Online gathering"),
        activity_ideas=("Year-in-review memory wall", "New Year resolutions circle", "Countdown trivia quiz"),
        wish_en="Happy New Year! Wishing our whole family joy, health, and wonderful memories together 🎉",
        wish_te="నూతన సంవత్సర శుభాకాంక్షలు! మన కుటుంబమంతా సంతోషంగా, ఆరోగ్యంగా ఉండాలని కోరుకుంటున్నాను 🎉",
        wish_hi="नव वर्ष की हार्दिक शुभकामनाएँ! पूरे परिवार को खुशियाँ और अच्छा स्वास्थ्य मिले 🎉",
        wish_ta="புத்தாண்டு நல்வாழ்த்துக்கள்! நம் குடும்பம் முழுவதும் மகிழ்ச்சியுடனும் நலமுடனும் இருக்கட்டும் 🎉",
        greeting_en="Hey family! New Year is coming 🎉 Are we ready to celebrate together?",
        greeting_te="హే కుటుంబం! కొత్త సంవత్సరం వస్తోంది 🎉 అందరం కలిసి జరుపుకుందామా?",
        greeting_hi="अरे परिवार! नया साल आ रहा है 🎉 क्या हम सब मिलकर जश्न मनाने के लिए तैयार हैं?",
        greeting_ta="வணக்கம் குடும்பமே! புத்தாண்டு வருகிறது 🎉 ஒன்றாகக் கொண்டாடலாமா?",
    ),
    FestivalEntry(
        slug="lohri",
        name="Lohri",
        emoji="🔥",
        category="festival",
        region="north_india",
        fixed_month_day=(1, 13),
        accent="#ea580c",
        poll_question="How should we celebrate Lohri?",
        poll_options=("Bonfire & snacks", "Traditional dinner", "Music & dance", "Video call wishes"),
        activity_ideas=("Evening snacks & folk songs", "Share winter favorite foods"),
        wish_en="Happy Lohri! May warmth, laughter, and harvest blessings fill our home 🔥",
        wish_hi="लोहड़ी की लख-लख बधाइयाँ! घर में खुशियाँ और समृद्धि आए 🔥",
        greeting_en="Lohri is almost here 🔥 Want to plan snacks and family songs together?",
    ),
    FestivalEntry(
        slug="sankranti",
        name="Makar Sankranti",
        emoji="🪁",
        category="festival",
        region="pan_india",
        annual_dates={2025: (1, 14), 2026: (1, 14), 2027: (1, 15), 2028: (1, 15)},
        accent="#f59e0b",
        poll_question="What should we do for Sankranti?",
        poll_options=("Traditional festive meal", "Kite flying / terrace hangout", "Family gathering at home", "Festival quiz online"),
        activity_ideas=("Prepare traditional sweets & meal", "Muggu / rangoli photo contest", "Sankranti family quiz"),
        wish_en="Happy Makar Sankranti! May this harvest season bring abundance and happiness 🪁",
        wish_te="సంక్రాంతి శుభాకాంక్షలు! మన ఇంటికి ఆనందం, ఐశ్వర్యం, శుభాలు కలగాలని కోరుకుంటున్నాను 🪁",
        wish_hi="मकर संक्रांति की शुभकामनाएँ! आपके जीवन में खुशियाँ और मिठास भरी रहे 🪁",
        wish_ta="மகர சங்கராந்தி நல்வாழ்த்துக்கள்! மகிழ்ச்சியும் வளமும் பெருகட்டும் 🪁",
        greeting_en="Sankranti is around the corner 🪁 Would you like to plan a traditional meal or festival quiz?",
        greeting_te="సంక్రాంతి పండుగ దగ్గరకు వచ్చింది 🪁 సాంప్రదాయ భోజనం లేదా ఫెస్టివల్ క్విజ్ ప్లాన్ చేద్దామా?",
    ),
    FestivalEntry(
        slug="pongal",
        name="Pongal",
        emoji="🌾",
        category="festival",
        region="south_india",
        annual_dates={2025: (1, 14), 2026: (1, 15), 2027: (1, 15), 2028: (1, 15)},
        accent="#16a34a",
        poll_question="How should we celebrate Pongal?",
        poll_options=("Sweet Pongal cook-together", "Family lunch", "Kolam photo challenge", "Video catch-up"),
        activity_ideas=("Cook sweet Ven/Sakkarai Pongal", "Kolam design showcase", "Gratitude sharing circle"),
        wish_en="Happy Pongal! Wishing our family prosperity, gratitude, and joyful celebrations 🌾",
        wish_ta="இனிய பொங்கல் நல்வாழ்த்துக்கள்! நம் குடும்பத்தில் மகிழ்ச்சியும் வளமும் பொங்கட்டும் 🌾",
        wish_te="పొంగల్ శుభాకాంక్షలు! ఇంటినిండా సంతోషం, శుభాలు కలగాలని కోరుకుంటున్నాను 🌾",
        greeting_en="Pongal is coming soon 🌾 Shall we organize a festive lunch or kolam challenge?",
        greeting_ta="பொங்கல் நெருங்கிவிட்டது 🌾 குடும்ப விருந்து அல்லது கோலப் போட்டி ஏற்பாடு செய்யலாமா?",
    ),
    FestivalEntry(
        slug="republic_day",
        name="Republic Day",
        emoji="🇮🇳",
        category="cultural",
        region="pan_india",
        fixed_month_day=(1, 26),
        accent="#2563eb",
        poll_question="How should we spend Republic Day?",
        poll_options=("Morning breakfast together", "Family outing", "Patriotic movie marathon", "Relaxed day at home"),
        activity_ideas=("India trivia quiz", "Watch the parade together"),
        wish_en="Happy Republic Day to everyone in our family! 🇮🇳",
        greeting_en="Republic Day is coming up 🇮🇳 Want to plan a family brunch or India trivia quiz?",
    ),
    FestivalEntry(
        slug="vasant_panchami",
        name="Vasant Panchami",
        emoji="🌼",
        category="festival",
        region="north_india",
        annual_dates={2025: (2, 2), 2026: (1, 23), 2027: (2, 11), 2028: (1, 31)},
        accent="#eab308",
        poll_question="How should we mark Vasant Panchami?",
        poll_options=("Yellow-themed breakfast", "Saraswati puja at home", "Kids creative corner", "Family video call"),
        activity_ideas=("Dress in yellow photo share", "Art & storytelling afternoon"),
        wish_en="Happy Vasant Panchami! Wishing wisdom, creativity, and bright beginnings 🌼",
        greeting_en="Vasant Panchami is approaching 🌼 Want to plan a creative afternoon or yellow-theme photo?",
    ),
    FestivalEntry(
        slug="maha_shivaratri",
        name="Maha Shivaratri",
        emoji="🕉️",
        category="festival",
        region="pan_india",
        annual_dates={2025: (2, 26), 2026: (2, 15), 2027: (3, 6), 2028: (2, 23)},
        accent="#6366f1",
        poll_question="Would the family like to coordinate for Maha Shivaratri?",
        poll_options=("Temple visit together", "Home prayers & bhajans", "Fasting-friendly meal plan", "Share wishes only"),
        activity_ideas=("Evening devotional music", "Coordinate temple timing"),
        wish_en="Wishing our family peace, strength, and blessings on Maha Shivaratri 🕉️",
        wish_te="మహా శివరాత్రి శుభాకాంక్షలు! శివయ్య ఆశీస్సులు ఎప్పుడూ మన కుటుంబంపై ఉండాలి 🕉️",
        greeting_en="Maha Shivaratri is coming soon 🕉️ Would you like to coordinate temple or prayer plans?",
    ),
    FestivalEntry(
        slug="holi",
        name="Holi",
        emoji="🎨",
        category="festival",
        region="pan_india",
        annual_dates={2025: (3, 14), 2026: (3, 4), 2027: (3, 22), 2028: (3, 11)},
        accent="#ec4899",
        poll_question="Where should we play Holi this year?",
        poll_options=("At home terrace/garden", "Park or neighborhood", "Festive lunch only", "Online wishes & photo collage"),
        activity_ideas=("Eco-friendly colors hangout", "Gujiya & thandai tasting", "Best colorful selfie poll"),
        wish_en="Happy Holi! Wishing everyone vibrant colors, laughter, and sweet moments 🎨",
        wish_hi="होली मुबारक! आपके जीवन में रंग, उमंग और ढेर सारी खुशियाँ हों 🎨",
        wish_te="హోలీ శుభాకాంక్షలు! మీ జీవితంలో రంగులు, సంతోషాలు నిండాలని కోరుకుంటున్నాను 🎨",
        greeting_en="Holi is almost here 🎨 Want to poll everyone on colors, sweets, and meetup plans?",
    ),
    FestivalEntry(
        slug="ugadi",
        name="Ugadi",
        emoji="🥭",
        category="festival",
        region="south_india",
        annual_dates={2025: (3, 30), 2026: (3, 19), 2027: (4, 7), 2028: (3, 27)},
        accent="#84cc16",
        poll_question="How should we celebrate Ugadi?",
        poll_options=("Ugadi Pachadi & traditional lunch", "Family gathering at home", "Morning temple visit", "Video call blessings"),
        activity_ideas=("Prepare Ugadi Pachadi together", "Share blessings & hopes for the new year", "Panchangam catch-up"),
        wish_en="Happy Ugadi! Wishing our family a year full of sweetness, joy, and good health 🥭",
        wish_te="శ్రీ ఉగాది శుభాకాంక్షలు! ఈ కొత్త ఏడాది మనకు ఆరోగ్యం, ఆనందం, విజయం తీసుకురావాలి 🥭",
        greeting_en="Ugadi is coming up 🥭 Shall we coordinate the festive lunch and invite everyone?",
        greeting_te="ఉగాది పండుగ దగ్గరకు వచ్చింది 🥭 పండుగ భోజనం మరియు కుటుంబ సమావేశాన్ని ప్లాన్ చేద్దామా?",
    ),
    FestivalEntry(
        slug="gudi_padwa",
        name="Gudi Padwa",
        emoji="🌸",
        category="festival",
        region="north_india",
        annual_dates={2025: (3, 30), 2026: (3, 19), 2027: (4, 7), 2028: (3, 27)},
        accent="#f97316",
        poll_question="How should we celebrate Gudi Padwa?",
        poll_options=("Family breakfast & Shrikhand", "Raise the Gudi together", "Visit relatives", "Video call wishes"),
        activity_ideas=("Traditional attire photo share", "Festive lunch menu vote"),
        wish_en="Happy Gudi Padwa! Wishing new beginnings and abundant happiness 🌸",
        greeting_en="Gudi Padwa is coming soon 🌸 Want to plan a family get-together?",
    ),
    FestivalEntry(
        slug="eid_al_fitr",
        name="Eid al-Fitr",
        emoji="🌙",
        category="festival",
        region="pan_india",
        # Astronomical/lunar dates can shift +/-1 day depending on moon sighting
        annual_dates={2025: (3, 31), 2026: (3, 20), 2027: (3, 10), 2028: (2, 27)},
        accent="#0d9488",
        poll_question="How should we celebrate Eid together?",
        poll_options=("Eid feast at home", "Evening outing & sweets", "Visit family", "Video call greetings"),
        activity_ideas=("Share sheer khurma / biryani photos", "Family wishes exchange"),
        wish_en="Eid Mubarak! Wishing our family peace, blessings, and joyful celebrations 🌙",
        wish_hi="ईद मुबारक! पूरे परिवार को सुख, शांति और बरकत मिले 🌙",
        greeting_en="Eid al-Fitr is approaching 🌙 Would you like to send wishes or plan a festive meal?",
    ),
    FestivalEntry(
        slug="ram_navami",
        name="Ram Navami",
        emoji="🪔",
        category="festival",
        region="pan_india",
        annual_dates={2025: (4, 6), 2026: (3, 26), 2027: (4, 15), 2028: (4, 3)},
        accent="#d97706",
        poll_question="How should we mark Ram Navami?",
        poll_options=("Prasad & lunch at home", "Temple visit", "Storytelling for kids", "Share wishes"),
        activity_ideas=("Share Ramayana stories with kids", "Panakam & traditional lunch"),
        wish_en="Happy Ram Navami! Wishing our family harmony, courage, and blessings 🪔",
        wish_te="శ్రీరామ నవమి శుభాకాంక్షలు! శ్రీరాముని ఆశీస్సులు మన కుటుంబంపై ఉండాలి 🪔",
        greeting_en="Ram Navami is coming soon 🪔 Want to coordinate prayers or lunch plans?",
    ),
    FestivalEntry(
        slug="baisakhi",
        name="Baisakhi / Vishu",
        emoji="🌻",
        category="festival",
        region="pan_india",
        annual_dates={2025: (4, 14), 2026: (4, 14), 2027: (4, 14), 2028: (4, 14)},
        accent="#ca8a04",
        poll_question="How should we celebrate Baisakhi / Vishu?",
        poll_options=("Festive Sadhya / lunch", "Family gathering", "Kids gift / blessings", "Video call"),
        activity_ideas=("Festive food photo thread", "Family blessings call"),
        wish_en="Happy Baisakhi and Vishu! Wishing joy, prosperity, and sunny days ahead 🌻",
        greeting_en="Baisakhi & Vishu are just around the corner 🌻 Ready to plan something special?",
    ),
    FestivalEntry(
        slug="mothers_day",
        name="Mother's Day",
        emoji="💐",
        category="family_day",
        region="global",
        nth_weekday=(5, 6, 2),  # 2nd Sunday of May
        accent="#e11d48",
        poll_question="How should we surprise Mom on Mother's Day?",
        poll_options=("Homemade brunch/dinner", "Restaurant treat", "Memory video & gifts", "Family picnic"),
        activity_ideas=("Create a collaborative Mom memory story", "Record voice wishes from everyone"),
        wish_en="Happy Mother's Day! Thank you for the endless love and warmth you bring our family 💐",
        wish_te="మాతృ దినోత్సవ శుభాకాంక్షలు! మీ ప్రేమకు ధన్యవాదాలు 💐",
        greeting_en="Mother's Day is coming up 💐 Shall we secretly plan a surprise or tribute story?",
    ),
    FestivalEntry(
        slug="fathers_day",
        name="Father's Day",
        emoji="👔",
        category="family_day",
        region="global",
        nth_weekday=(6, 6, 3),  # 3rd Sunday of June
        accent="#0284c7",
        poll_question="How should we celebrate Dad on Father's Day?",
        poll_options=("Cook his favorite meal", "Outdoor outing", "Game night together", "Surprise tribute call"),
        activity_ideas=("'Who Knows Dad Best?' trivia quiz", "Share favorite memories with Dad"),
        wish_en="Happy Father's Day! Grateful for your guidance, humor, and love every single day 👔",
        wish_te="పితృ దినోత్సవ శుభాకాంక్షలు! మీ మార్గదర్శకత్వానికి ధన్యవాదాలు 👔",
        greeting_en="Father's Day is approaching 👔 Want to launch a 'Who Knows Dad Best?' quiz or meal poll?",
    ),
    FestivalEntry(
        slug="eid_al_adha",
        name="Eid al-Adha",
        emoji="✨",
        category="festival",
        region="pan_india",
        annual_dates={2025: (6, 7), 2026: (5, 27), 2027: (5, 16), 2028: (5, 5)},
        accent="#0f766e",
        poll_question="How should we gather for Eid al-Adha?",
        poll_options=("Family feast at home", "Dinner outing", "Evening tea & sweets", "Video call wishes"),
        activity_ideas=("Share wishes & family photos", "Coordinate dinner timing"),
        wish_en="Eid al-Adha Mubarak! Wishing our family blessings, kindness, and togetherness ✨",
        greeting_en="Eid al-Adha is coming up ✨ Would you like to organize dinner plans or send wishes?",
    ),
    FestivalEntry(
        slug="independence_day",
        name="Independence Day",
        emoji="🇮🇳",
        category="cultural",
        region="pan_india",
        fixed_month_day=(8, 15),
        accent="#15803d",
        poll_question="What should we do for the Independence Day holiday?",
        poll_options=("Family lunch together", "Day trip / outing", "Movie night at home", "Chill & catch up"),
        activity_ideas=("Long-weekend outing poll", "Heritage trivia game"),
        wish_en="Happy Independence Day! Wishing pride, unity, and peace to our family 🇮🇳",
        greeting_en="Independence Day is coming up 🇮🇳 Want to poll the group on long-weekend plans?",
    ),
    FestivalEntry(
        slug="raksha_bandhan",
        name="Raksha Bandhan",
        emoji="🧵",
        category="festival",
        region="pan_india",
        annual_dates={2025: (8, 9), 2026: (8, 28), 2027: (8, 17), 2028: (8, 5)},
        accent="#db2777",
        poll_question="How should siblings celebrate Raksha Bandhan?",
        poll_options=("Gather at home", "Lunch outing", "Video call & courier Rakhi", "Siblings game night"),
        activity_ideas=("Share childhood sibling photos", "Coordinate Rakhi gifts & timings"),
        wish_en="Happy Raksha Bandhan! Celebrating the unbreakable bond of love and laughter 🧵",
        wish_hi="रक्षाबंधन की शुभकामनाएँ! भाई-बहन का यह प्यारा बंधन हमेशा मजबूत रहे 🧵",
        wish_te="రక్షా బంధన్ శుభాకాంక్షలు! అన్నాచెల్లెళ్ల అనుబంధం ఎప్పుడూ సంతోషంగా ఉండాలి 🧵",
        greeting_en="Raksha Bandhan is coming soon 🧵 Want to share sibling throwback photos or plan a meetup?",
    ),
    FestivalEntry(
        slug="onam",
        name="Onam",
        emoji="🌺",
        category="festival",
        region="south_india",
        annual_dates={2025: (9, 5), 2026: (8, 26), 2027: (9, 12), 2028: (9, 1)},
        accent="#10b981",
        poll_question="How should we celebrate Onam?",
        poll_options=("Onam Sadhya feast", "Pookkalam photo contest", "Family gathering", "Video call celebration"),
        activity_ideas=("Pookkalam floral carpet showcase", "Coordinate Sadhya dishes"),
        wish_en="Happy Onam! Wishing prosperity, joy, and a feast full of love 🌺",
        greeting_en="Onam is approaching 🌺 Ready to coordinate a Sadhya feast or pookkalam showcase?",
    ),
    FestivalEntry(
        slug="janmashtami",
        name="Krishna Janmashtami",
        emoji="🦚",
        category="festival",
        region="pan_india",
        annual_dates={2025: (8, 16), 2026: (9, 4), 2027: (8, 25), 2028: (8, 13)},
        accent="#4f46e5",
        poll_question="How should we celebrate Janmashtami?",
        poll_options=("Home puja & sweets", "Kids Krishna costume photos", "Temple visit", "Evening bhajans"),
        activity_ideas=("Share cute childhood/kids photos", "Mythology fun quiz"),
        wish_en="Happy Janmashtami! Wishing peace, playfulness, and blessings to our home 🦚",
        greeting_en="Janmashtami is almost here 🦚 Want to plan home prayers or a fun family quiz?",
    ),
    FestivalEntry(
        slug="ganesh_chaturthi",
        name="Ganesh Chaturthi",
        emoji="🐘",
        category="festival",
        region="pan_india",
        annual_dates={2025: (8, 27), 2026: (9, 14), 2027: (9, 4), 2028: (8, 23)},
        accent="#ea580c",
        poll_question="How should we celebrate Ganesh Chaturthi?",
        poll_options=("Eco-friendly Ganpati at home", "Modak / Undrallu feast", "Visit family mandals", "Group video aarti"),
        activity_ideas=("Eco-friendly idol decoration", "Modak recipe sharing", "Group aarti schedule"),
        wish_en="Ganpati Bappa Morya! Wishing wisdom, joy, and smooth beginnings for our family 🐘",
        wish_te="వినాయక చవితి శుభాకాంక్షలు! విఘ్నేశ్వరుని ఆశీస్సులు ఎల్లప్పుడూ మనతో ఉండాలి 🐘",
        wish_hi="गणेश चतुर्थी की शुभकामनाएँ! गणपति बप्पा मोरया 🐘",
        greeting_en="Ganesh Chaturthi is coming up 🐘 Shall we coordinate prayers, sweets, or a family visit?",
    ),
    FestivalEntry(
        slug="navratri",
        name="Navratri Begins",
        emoji="💃",
        category="festival",
        region="pan_india",
        annual_dates={2025: (9, 22), 2026: (10, 11), 2027: (9, 30), 2028: (9, 19)},
        accent="#c026d3",
        poll_question="What should we plan for Navratri?",
        poll_options=("Garba / Dandiya night", "Bathukamma / Golu visit", "Daily color photo challenge", "Family dinner"),
        activity_ideas=("9-day color theme photo wall", "Traditional music & dance night"),
        wish_en="Happy Navratri! Wishing nine nights of joy, energy, and togetherness 💃",
        greeting_en="Navratri is about to start 💃 Want to start a daily color challenge or plan a meetup?",
    ),
    FestivalEntry(
        slug="dussehra",
        name="Dussehra / Vijayadashami",
        emoji="🏹",
        category="festival",
        region="pan_india",
        annual_dates={2025: (10, 2), 2026: (10, 20), 2027: (10, 9), 2028: (9, 27)},
        accent="#b45309",
        poll_question="How should we celebrate Dussehra?",
        poll_options=("Family feast at home", "Visit elders for blessings", "Outing / fair visit", "Festive video call"),
        activity_ideas=("Exchange blessings with elders", "Family storytelling about good triumphing"),
        wish_en="Happy Dussehra! Wishing victory, health, and brightness for everyone in our family 🏹",
        wish_te="దసరా శుభాకాంక్షలు! అమ్మవారి ఆశీస్సులతో మనందరికీ విజయం, సంతోషం కలగాలి 🏹",
        wish_hi="दशहरा की हार्दिक शुभकामनाएँ! बुराई पर अच्छाई की जीत हमेशा हो 🏹",
        greeting_en="Dussehra is coming up 🏹 Would you like to organize a family dinner or gathering?",
    ),
    FestivalEntry(
        slug="karwa_chauth",
        name="Karwa Chauth",
        emoji="🌕",
        category="festival",
        region="north_india",
        annual_dates={2025: (10, 10), 2026: (10, 29), 2027: (10, 18), 2028: (10, 7)},
        accent="#be123c",
        poll_question="How should we plan for Karwa Chauth evening?",
        poll_options=("Family dinner after moonrise", "Terrace gathering", "Festive photos & wishes", "Relaxed home evening"),
        activity_ideas=("Coordinate dinner & mehendi afternoon"),
        wish_en="Happy Karwa Chauth! Wishing love, health, and togetherness 🌕",
        greeting_en="Karwa Chauth is approaching 🌕 Want to coordinate dinner or family wishes?",
    ),
    FestivalEntry(
        slug="diwali",
        name="Diwali",
        emoji="🪔",
        category="festival",
        region="pan_india",
        annual_dates={2025: (10, 20), 2026: (11, 8), 2027: (10, 29), 2028: (10, 17)},
        accent="#f59e0b",
        poll_question="How should we celebrate Diwali together?",
        poll_options=("Diyas & dinner at home", "Game night & sweets", "Visit relatives", "Big family video call"),
        activity_ideas=("Rangoli & diya lighting contest", "Diwali card/trivia night", "Gift & sweets swap"),
        wish_en="Happy Diwali! May the festival of lights fill our home with joy, warmth, and prosperity 🪔",
        wish_te="దీపావళి శుభాకాంక్షలు! దీపాల వెలుగులు మన ఇంట్లో ఆనందం, ఐశ్వర్యం నింపాలి 🪔",
        wish_hi="दीपावली की हार्दिक शुभकामनाएँ! माँ लक्ष्मी की कृपा सदैव बनी रहे 🪔",
        wish_ta="தீபாவளி நல்வாழ்த்துக்கள்! ஒளியும் மகிழ்ச்சியும் நம் இல்லத்தில் நிறையட்டும் 🪔",
        greeting_en="Diwali is almost here 🪔 Ready to plan diyas, sweets, and a family game night?",
        greeting_te="దీపావళి దగ్గరకు వచ్చింది 🪔 దీపాలు, స్వీట్లు, మరియు ఫ్యామిలీ గేమ్ నైట్ ప్లాన్ చేద్దామా?",
    ),
    FestivalEntry(
        slug="christmas",
        name="Christmas",
        emoji="🎄",
        category="global",
        region="global",
        fixed_month_day=(12, 25),
        accent="#dc2626",
        poll_question="How should we celebrate Christmas?",
        poll_options=("Tree, dinner & gifts at home", "Restaurant brunch", "Secret Santa exchange", "Cozy video call"),
        activity_ideas=("Secret Santa gift draw", "Bake cookies or plum cake", "Holiday movie night"),
        wish_en="Merry Christmas! Wishing our family warmth, laughter, and cozy holiday memories 🎄",
        wish_te="క్రిస్మస్ శుభాకాంక్షలు! మన కుటుంబమంతా సంతోషంగా జరుపుకోవాలని కోరుకుంటున్నాను 🎄",
        wish_hi="मेरी क्रिसमस! पूरे परिवार को खुशियाँ और शांति मिले 🎄",
        greeting_en="Christmas is right around the corner 🎄 Want to organize Secret Santa or dinner plans?",
    ),
)


def resolve_festival_date(entry: FestivalEntry, year: int) -> date | None:
    if entry.fixed_month_day:
        return date(year, entry.fixed_month_day[0], entry.fixed_month_day[1])
    if entry.annual_dates and year in entry.annual_dates:
        m, d = entry.annual_dates[year]
        return date(year, m, d)
    if entry.nth_weekday:
        month, weekday, nth = entry.nth_weekday
        return _nth_weekday_of_month(year, month, weekday, nth)
    return None


def local_today(tz_name: str | None = None) -> date:
    now_utc = datetime.now(timezone.utc)
    if tz_name and tz_name.strip():
        try:
            return now_utc.astimezone(ZoneInfo(tz_name.strip())).date()
        except ZoneInfoNotFoundError:
            pass
    return now_utc.date()


def localize_festival_text(entry: FestivalEntry, language: str | None = None) -> tuple[str, str]:
    lang = (language or "en-IN").lower()
    if lang.startswith("te"):
        return (entry.greeting_te or entry.greeting_en, entry.wish_te or entry.wish_en)
    if lang.startswith("hi"):
        return (entry.greeting_hi or entry.greeting_en, entry.wish_hi or entry.wish_en)
    if lang.startswith("ta"):
        return (entry.greeting_ta or entry.greeting_en, entry.wish_ta or entry.wish_en)
    return (entry.greeting_en, entry.wish_en)


def get_upcoming_festivals(
    *,
    tz_name: str | None = None,
    days_ahead: int = 30,
    region: str = "all",
    language: str | None = None,
    reference_date: date | None = None,
) -> list[dict]:
    today = reference_date or local_today(tz_name)
    norm_region = (region or "all").lower()
    results: list[dict] = []

    for entry in FESTIVAL_CALENDAR:
        if norm_region != "all" and entry.region not in ("global", "pan_india", norm_region):
            continue

        # Check current year and next year so late-December sees New Year / Sankranti / Pongal!
        candidate: date | None = None
        for yr in (today.year, today.year + 1):
            d = resolve_festival_date(entry, yr)
            if d is None:
                continue
            diff = (d - today).days
            if 0 <= diff <= days_ahead:
                candidate = d
                break

        if candidate is None:
            continue

        days_until = (candidate - today).days
        greeting, wish = localize_festival_text(entry, language)
        results.append(
            {
                "occasion_key": f"festival:{entry.slug}:{candidate.year}",
                "slug": entry.slug,
                "title": entry.name,
                "emoji": entry.emoji,
                "category": entry.category,
                "region": entry.region,
                "date": candidate.isoformat(),
                "days_until": days_until,
                "is_user_defined": False,
                "accent": entry.accent,
                "greeting": greeting,
                "wish_text": wish,
                "suggested_poll": {
                    "question": entry.poll_question,
                    "options": list(entry.poll_options),
                },
                "activity_ideas": list(entry.activity_ideas),
            }
        )

    results.sort(key=lambda r: (r["days_until"], r["title"]))
    return results
