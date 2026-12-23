// Normalize common Tamil words and Latin spellings in food requests.
// Keep unknown words. Affirmations must be a complete, explicit reply.
const terms = [
  [/\b(?:sri|sree|shree|shri) krishna (?:coffee|caffee|kafe|cafe)\b/g, 'sree krishna kafe'],
  [/\b(?:missala|masalla|massala) (?:dosa|dosai|dough sa)\b/g, 'masala dosa'],
  [/ஸ்ரீ கிருஷ்ணா (?:கஃபே|கபே|கேஃபே)|ஸ்ரீ கிருஷ்ண கஃபே/g, 'sree krishna kafe'],
  [/என் அருகில்|பக்கத்தில்|அருகில்|என் ஏரியாவில்|\b(?:en area la|en area|pakkathula)\b/g, 'near me'],
  [/கொரமங்கலா(?:வில்)?|கோரமங்கலா(?:வில்)?/g, 'koramangala'],
  [/அடையார(?:ில்|்)?/g, 'adyar'],
  [/சென்னையில்|சென்னை|மெட்ராஸ்/g, 'chennai'],
  [/பெங்களூரில்|பெங்களூர்|பெங்களூரு/g, 'bengaluru'],
  [/மதுரையில்|மதுரை/g, 'madurai'],
  [/கோயம்புத்தூரில்|கோயம்புத்தூர்|கோவை/g, 'coimbatore'],
  [/ஹைதராபாத்|ஹைதராபாத்தில்/g, 'hyderabad'],
  [/உணவகங்கள்|உணவகத்தை|உணவகம்|ஹோட்டல்கள்|ரெஸ்டாரண்ட்கள்/g, 'restaurant'],
  [/இந்திராநகர்|இந்திரா நகர்/g, 'indiranagar'],
  [/குறைவான காரம்|காரம் வேண்டாம்|காரம் வேணாம்|\b(?:kaaram|karam) (?:venam|vendam)\b/g, 'mild'],
  [/வணக்கம்|\bvanakkam\b/g, 'hello'],
  [/காரம் குறைவாக|காரம் கம்மி|காரமில்லாமல்|\b(?:kaaram|karam|spicy) (?:kammi|illama)\b/g, 'less spicy'],
  [/காரமான|காரமாக|காரமா|காரம்|ஸ்பைசி|\b(?:ka+ram+a?|ka+ramana|spicya)\b/g, 'spicy'],
  [/அசைவம்|நான் வெஜ்/g, 'nonveg'],
  [/சைவம்|சைவ|வெஜ்|சைவ உணவு|\bsaivam\b/g, 'veg'],
  [/(?:ஃ?ப்ரைட்|ஃ?பிரைட்|ஃ?பிரைடு|பொரித்த|fried) (?:சிக்கன்|கோழி|chicken)/g, 'fried chicken'],
  [/டிப்/g, 'dip'],
  [/சோர்வாக|சோர்வா|களைப்பா/g, 'tired'],
  [/வருத்தமா|சோகமா/g, 'sad'],
  [/அவசரமா/g, 'in a hurry'],
  [/பிறந்தநாள்/g, 'birthday'],
  [/சிக்கன்|கோழி/g, 'chicken'],
  [/மட்டன்/g, 'mutton'],
  [/பன்னீர்|பனீர்|பண்ணீர்|பணீர்|பனிர்|பன்னிர்|\bpanir\b/g, 'paneer'],
  [/மசாலா|மசால|மஸாலா/g, 'masala'],
  [/தோசைகள்|தோசை|தோசா|தோச|\b(?:dosai|dhosai|thosai|dosay|dhosa)\b/g, 'dosa'],
  [/இட்லி|இட்லீ|\bidly\b/g, 'idli'],
  [/சாம்பார்/g, 'sambar'],
  [/பிரியாணி|பிரியானி|பிரயாணி|\bbriyani\b/g, 'biryani'],
  [/வறுத்த அரிசி|ஃப்ரைட் ரைஸ்/g, 'fried rice'],
  [/சாதம்|ரைஸ்/g, 'rice'],
  [/பரோட்டா/g, 'paratha'],
  [/இனிப்பு|ஸ்வீட்/g, 'sweet'],
  [/முட்டை|\bmuttai\b/g, 'egg'],
  [/வேர்க்கடலை|நிலக்கடலை|பீனட்|\bverkadalai\b/g, 'peanut'],
  [/பால் பொருட்கள்/g, 'dairy'],
  [/பால்|\bpaal\b/g, 'milk'],
  [/முந்திரி|\bmundhiri\b/g, 'cashew'],
  [/இல்லாமல்|இல்லாம|\billama(?:l)?\b/g, 'free'],
  [/சோயா/g, 'soy'],
  [/குளூட்டன்/g, 'gluten'],
  [/நூடுல்ஸ்/g, 'noodles'],
  [/அலர்ஜி|ஒவ்வாமை/g, 'allergy'],
  [/ரூபாய்க்குள்|ரூபாய்க்கு|ரூபாய்|ரூபா|\brooba(?:i)?\b/g, 'rupees'],
  [/நிமிடங்கள்|நிமிடத்தில்|நிமிஷம்|நிமிடம்|\bnimisham\b/g, 'minutes'],
  [/முன்னூறு|முந்நூறு/g, '300'],
  [/இருநூறு/g, '200'],
  [/ஐநூறு/g, '500'],
  [/முதல் ஆப்ஷன்|முதல் ஒன்று|முதலாவது|முதல்|ஃபர்ஸ்ட்|பர்ஸ்ட்|\bmodhalavadhu\b/g, 'first'],
  [/இரண்டாவது|ரெண்டாவது|செகண்ட்|\brendavadhu\b/g, 'second'],
  [/இரண்டு|ரெண்டு|\b(?:rendu|irandu)\b/g, 'two'],
  [/மூன்று|மூணு|\bmoonu\b/g, 'three'],
  [/ஒரு|ஒன்று|ஒன்னு|\b(?:oru|onnu)\b/g, 'one'],
  [/உணவகம்|ஹோட்டல்|ரெஸ்டாரன்ட்|ரெஸ்டாரண்ட்|\bhotel\b/g, 'restaurant'],
  [/சாப்பாடு|சாப்பிட|உணவு|\b(?:saapadu|sapadu|saapida|sapida)\b/g, 'food'],
  [/பசிக்குது|பசிக்கிறது|\bpasikudhu\b/g, 'hungry'],
  [/காட்டு|பரிந்துரை|சொல்லுங்க|\b(?:sollunga|kaatu|kattunga)\b/g, 'show'],
  [/ஆர்டர்|ஆடர்/g, 'order'],
  [
    /எனக்கு|எங்களுக்கு|வேண்டும்|வேணும்|பண்ணுங்க|செய்யுங்கள்|பண்ணு|கொடுங்கள்|குடுங்க|\b(?:enakku|enaku|ennaku|venum|vendum|vaenum|pannu(?:nga)?|kudunga|kodunga)\b/g,
    ' ',
  ],
]
export function normalizeSpeech(source) {
  const raw = source
    .toLowerCase()
    .trim()
    .replace(/[.!?,।]+$/, '')
  if (
    /^(?:ஆம்|ஆமாம்|ஆமா|சரி|aama|aamam|amaam|seri|sari)(?:[,]? (?:ஆர்டர் பண்ணுங்க|ஆர்டர் பண்ணு|order pannu(?:nga)?))?$/.test(
      raw,
    )
  )
    return 'yes'
  if (/^(?:இல்லை|வேண்டாம்|வேணாம்|illa|illai|venam|vendam)$/.test(raw)) return 'no'
  if (/^(?:ரெண்டு ஆக்கு|இரண்டாக்கு|rendu aakku|rendu aaku|rendu pannunga)$/.test(raw)) return 'make it two'
  if (/^(?:ஆர்டர் நிலை|என் ஆர்டர் எங்கே|order enga|order enga irukku)$/.test(raw)) return 'track order'
  if (/^(?:ஆர்டரை ரத்து செய்|ஆர்டர் கேன்சல் பண்ணுங்க|order cancel pannunga)$/.test(raw)) return 'cancel my order'
  if (/^(?:பரவாயில்லை|எதுவும்|நீங்களே சொல்லுங்க|neengale sollunga)$/.test(raw)) return 'you choose'
  if (/^(?:முதலாவது|முதல் ஒன்று|முதல் ஆப்ஷன்|first one) (?:வேண்டும்|வேணும்|venum)$/.test(raw)) return 'first'
  let text = raw
  for (const [pattern, to] of terms) text = text.replace(pattern, ' ' + to + ' ')
  if (/^(?:yes|confirm|place|go ahead|haan|ha|han|kar do)\b/.test(text.trim()) && raw !== text.trim())
    return raw
  const normalized = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b(\d+) (?:kulla irukanum|kulla|ulla|rs kulla)\b/g, 'within $1')
    .replace(
      /\b(peanuts?|milk|cashew|egg|dairy|soy|gluten|nuts?) (?:வேண்டாம்|வேணாம்|venam|vendam)/gu,
      'no $1',
    )
    .replace(/^(?:order )?(?:one )?food(?: order)?$/, 'order food')
    .replace(/^(?:order )?(?:one )?(?:dish|meal) order$/, 'order food')
  // A rejected dish must never become a request for that dish. Keep
  // recognized allergen exclusions ("peanut vendam") as filters above.
  if (/வேண்டாம்|வேணாம்|வேணா$|பண்ணாத|செய்யாத|\b(?:venam|vendam|vena|pannadha|pannadheenga)\b/.test(normalized))
    return 'no'
  return normalized
}
