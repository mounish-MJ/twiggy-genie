// Offline asset build. Supply a local Kokoro-82M ONNX directory, kokoro-js
// 1.2.1 and afconvert. The production app needs none of them.
import { catalogue } from '../src/commerce.js'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
const { KokoroTTS } = await import(
  pathToFileURL(
    createRequire(import.meta.url).resolve('kokoro-js', {
      paths: [process.env.VOICE_TOOLS || process.cwd()],
    }),
  )
)
const tts = await KokoroTTS.from_pretrained(process.env.KOKORO_MODEL, { dtype: 'q8', device: 'cpu' })
const texts = {
  hello: 'Hi! How can I help you today?',
  login: 'Hi! I can help you sign in. Do you have an account, or would you like to create one?',
  returning: 'Welcome back! Enter your email, then type your password privately and tap Sign in.',
  register:
    'Let’s get you set up. Enter your email, choose a password with at least ten characters, and tap Create account.',
  choose: 'Sure. What are you craving? You can also tell me a restaurant name.',
  flavour: 'How about something spicy, something light, or a sweet treat?',
  repeat: 'Sorry, I missed that. Could you say it again?',
  pause: 'Okay. I’ll leave that in your cart for now.',
  dip: 'Would you like garlic yogurt dip with that? It’s thirty five rupees extra.',
  details:
    'The garlic yogurt dip contains dairy. It’s thirty five rupees extra. Would you like to add it?',
  placed: "You're all set! Your order is in. I'll keep you posted.",
  cleared: 'Okay, your cart is empty.',
  cancelled: 'Your order has been cancelled.',

  try: 'Here’s what I’d recommend.',
  comfort: 'Sounds like a tough day. Let’s keep this easy.',
  rush: 'Let’s get you something quick.',
  celebrate: 'That calls for a treat!',
  which: 'Which one sounds good?',
  add: 'Would you like me to add it?',

  pick: 'Which would you like, the first or the second?',
  area: 'Which neighbourhood should I check?',
  remember: 'Got it. I’ll remember that. Want to hear a couple of options?',
  preference: 'Do you feel like something spicy, something light, or something sweet?',
  change: 'Of course. What would you like to change?',
  status_PLACED: 'Your order is in. I’m waiting for the restaurant to accept it.',
  ACCEPTED: 'The restaurant has accepted your order.',
  PREPARING: 'They’re preparing your food now.',
  OUT_FOR_DELIVERY: 'Good news! Your food is on its way.',
  DELIVERED: 'Your food has been delivered. Enjoy!',
  hear: 'Yes, I can hear you. What would you like to eat?',
  intro:
    'I’m Genie, your food assistant. I can suggest a dish, build your cart, or track your order. What would you like to do?',
  well: "I'm doing well, thanks! Have you got anything in mind for lunch or dinner?",
  thanks: 'Anytime! Is there anything else you need?',
  limit: 'That would take you over budget. Want to try a smaller portion?',
  nomatch: "I couldn't find that within your preferences and budget. Want to try another dish?",
  diet: "Your saved diet doesn't include meat. How about a vegetarian option?",
  askAllergen: 'Which ingredient should I avoid?',
  review: 'What would you like to review before ordering?',
  usual: "You haven't ordered with me yet. What would you like to try?",
  unsure: "Let's start with one. Which dish would you like?",
}
const pronunciation = (name) =>
  name
    .replace('Mysore', 'My sore')
    .replace('Dosa', 'doh sah')
    .replace('Paneer', 'puh neer')
    .replace('Idli', 'Id lee')
    .replace('Kadai', 'kuh dye')
    .replace('Biryani', 'bir yaani')
    .replace('Veg ', 'Vej ')
    .replace('Chole Bhature', 'Cho lay bha too ray')
    .replace('Chaat', 'chaat')
    .replace('Jeera', 'Jee rah')
const dishes = [...catalogue.values()]
for (const dish of dishes) {
  const [name, ...variants] = dish.name.replaceAll(')', '').split(' (')
  const food = pronunciation(name)
  const slug = name.toLowerCase().replaceAll(' ', '-')
  texts['menu/' + slug] = 'How about ' + food + '?'
  texts['menu/or-' + slug] = 'Or you could try the ' + food + '.'
}
const singles = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
]
function number(n) {
  if (n < 20) return singles[n]
  if (n < 100)
    return (
      ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'][
        Math.floor(n / 10)
      ] + (n % 10 ? ' ' + singles[n % 10] : '')
    )
  const base = n >= 1000 ? 1000 : 100
  return (
    number(Math.floor(n / base)) +
    (base === 1000 ? ' thousand' : ' hundred') +
    (n % base ? ' ' + number(n % base) : '')
  )
}
for (const n of [...new Set(dishes.map((d) => d.price)), 284]) {
  texts['menu/p' + n] = number(n) + ' rupees.'
  texts['menu/p' + n * 2] = number(n * 2) + ' rupees.'
}
for (let n = 6; n <= 58; n++)
  texts['menu/t' + n] = 'About ' + number(n) + ' minutes for delivery. Shall I place the order?'
for (const dish of dishes) {
  const [name, ...variants] = dish.name.replaceAll(')', '').split(' (')
  const food = pronunciation(name)
  const slug = dish.name.toLowerCase().replace(/[()]/g, '').replaceAll(' ', '-')
  const order = [
    ...variants.filter((v) => v !== 'Combo').reverse(),
    food,
    ...(variants.includes('Combo') ? ['combo'] : []),
  ].join(' ')
  texts['menu/one-' + slug] = 'One ' + order + '.'
  texts['menu/two-' + name.toLowerCase().replaceAll(' ', '-')] = 'Two portions of ' + food + '.'
}
mkdirSync('public/voice/menu', { recursive: true })
const [part = 0, count = 1] = process.argv.slice(2).map(Number)
for (const [i, [key, text]] of Object.entries(texts).entries()) {
  if (process.env.PREFIX && !key.startsWith(process.env.PREFIX)) continue
  if (i % count !== part || (process.env.PROMPTS_ONLY && key.startsWith('menu/'))) continue
  const out = 'public/voice/' + key + '.wav'
  if (process.env.RESUME && existsSync(out)) continue
  const result = await tts.generate(text, { voice: 'af_kore', speed: 1.065 })
  const audio = result.audio
  let a = 0,
    b = audio.length,
    peak = 0
  while (a < b && Math.abs(audio[a]) < 0.007) a++
  while (b > a && Math.abs(audio[b - 1]) < 0.007) b--
  a = Math.max(0, a - 1440)
  b = Math.min(audio.length, b + 2400)
  if (b - a < 7000) throw Error('Short audio: ' + key)
  for (let j = a; j < b; j++) peak = Math.max(peak, Math.abs(audio[j]))
  const wav = Buffer.alloc(44 + (b - a) * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(24000, 24)
  wav.writeUInt32LE(48000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  for (let j = a; j < b; j++)
    wav.writeInt16LE(
      Math.round(
        audio[j] * Math.min(1.5, 0.94 / peak) * 32767 * Math.min(1, (j - a) / 200, (b - j) / 200),
      ),
      44 + (j - a) * 2,
    )
  writeFileSync(out, wav)
  console.log(i, key, ((b - a) / 24000).toFixed(2))
}
