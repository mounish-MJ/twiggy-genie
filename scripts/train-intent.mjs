// Fit a task-specific linear classifier over a frozen MiniLM encoder.
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
const require = createRequire(import.meta.url)
const { env, pipeline } = require(
  require.resolve('@huggingface/transformers', { paths: [process.env.VOICE_TOOLS || process.cwd()] }),
)
env.allowRemoteModels = false
env.localModelPath = process.cwd() + '/public/models/'
const examples = {
  discovery: [
    'where do people eat around here',
    'find good places to eat',
    'where can I have dinner nearby',
    'show me local eateries',
    'recommend a good place to eat',
    'what are the top dining spots',
    'where should we go for lunch',
    'good cafes around town',
    'find somewhere to dine',
    'places serving food in this area',
    'where can I eat out',
    'show food outlets in my neighbourhood',
  ],
  suggest: [
    'what sounds delicious',
    'help me choose lunch',
    'pick something yummy',
    'give me inspiration for dinner',
    'I am feeling hungry',
    'I need something to eat',
    'what would you recommend for me',
    'surprise me with food ideas',
    'I have no idea what to eat',
    'help me decide what to eat',
    'any meal ideas',
    'what should I have for lunch',
  ],
  tracking: [
    'where is my delivery',
    'has my food arrived',
    'is my meal on its way',
    'when will my order come',
    'whats happening with my delivery',
    'is my driver coming',
    'check the progress of my food',
    'did the restaurant accept my order',
    'has the food been dispatched',
    'how is my delivery going',
    'where is the food I bought',
    'delivery update please',
  ],
  cart: [
    'what is in my basket',
    'how much have I added so far',
    'show everything I picked',
    'what am I buying',
    'check my shopping basket',
    'can I see what I selected',
    'what did I put in my basket',
    'let me look at my cart',
    'show my selections',
    'give me a summary of my current basket',
    'what do I have in my trolley',
    'show chosen items',
  ],
  help: [
    'what services do you offer',
    'what can I ask you',
    'how can you help',
    'what are your abilities',
    'show me how to use this app',
    'what is your purpose',
    'how does this work',
    'what are your capabilities',
    'who is speaking',
    'tell me about yourself',
    'what can we do here',
    'can you assist me',
  ],
  other: [
    'tell me a joke',
    'what is the weather',
    'help me write code',
    'tell me a story',
    'explain quantum physics',
    'what is the capital of France',
    'play a song',
    'how are stocks doing',
    'can you solve math',
    'good morning',
    'change my password',
    'yes place the order',
    'no cancel that',
    'order two chicken biryanis',
    'add one extra dip',
    'remove paneer',
    'do not order anything',
    'I have a peanut allergy',
    'I am vegetarian',
    'make it two',
    'under three hundred',
    'swap it for dosa',
    'my usual order',
    'show spicy paneer under fifty',
    'book a movie ticket',
  ],
}
const heldout = [
  ['show me the best eateries close by', 'discovery'],
  ['find a nice dining spot around me', 'discovery'],
  ['I could use some dinner inspiration', 'suggest'],
  ['not sure what I feel like eating', 'suggest'],
  ['how far along is my food delivery', 'tracking'],
  ['has the rider picked up my meal', 'tracking'],
  ['show what I selected to eat', 'cart'],
  ['can I review the contents of my basket', 'cart'],
  ['what kinds of things are you able to help with', 'help'],
  ['what do you do for customers', 'help'],
  ['tell me about space travel', 'other'],
  ['yes please confirm', 'other'],
  ['add another serving', 'other'],
  ['no nuts please', 'other'],
]
const labels = Object.keys(examples)
const rows = Object.entries(examples).flatMap(([intent, lines]) => lines.map((line) => [line, intent]))
const extractor = await pipeline('feature-extraction', 'genie-intent', { dtype: 'q8', device: 'cpu' })
async function features(rows) {
  const out = []
  for (let i = 0; i < rows.length; i += 12) {
    const batch = rows.slice(i, i + 12)
    const embeddings = await extractor(
      batch.map((x) => x[0]),
      { pooling: 'mean', normalize: true },
    )
    out.push(...embeddings.tolist())
  }
  return out
}
const x = await features(rows)
const w = labels.map(() => Array(x[0].length).fill(0))
const b = labels.map(() => 0)
const probs = (v) => {
  const scores = w.map((row, k) => row.reduce((sum, a, i) => sum + a * v[i], b[k]))
  const peak = Math.max(...scores)
  const exp = scores.map((s) => Math.exp(s - peak))
  const total = exp.reduce((a, c) => a + c, 0)
  return exp.map((v) => v / total)
}
for (let epoch = 0; epoch < 160; epoch++) {
  for (let j = 0; j < rows.length; j++) {
    const i = (j * 29 + epoch * 7) % rows.length
    const v = x[i],
      predicted = probs(v),
      target = labels.indexOf(rows[i][1])
    for (let k = 0; k < w.length; k++) {
      const err = predicted[k] - (k === target ? 1 : 0)
      for (let d = 0; d < v.length; d++) w[k][d] -= 0.32 * (err * v[d] + 0.00025 * w[k][d])
      b[k] -= 0.06 * err
    }
  }
}
const h = await features(heldout)
let correct = 0
for (let i = 0; i < h.length; i++) {
  const scores = probs(h[i])
  const cls = labels[scores.indexOf(Math.max(...scores))]
  if (cls === heldout[i][1]) correct++
  console.log(heldout[i][0], cls, Math.max(...scores).toFixed(3), heldout[i][1])
}
const out = {
  labels,
  weights: w.map((row) => row.map((v) => +v.toFixed(6))),
  bias: b.map((v) => +v.toFixed(6)),
  training: rows.length,
  heldout: heldout.length,
  correct,
}
await writeFile('public/intent-head.json', JSON.stringify(out))
console.log('Held-out', correct, '/', heldout.length)
