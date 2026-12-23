// Use a Tamil system voice for Tamil and Tanglish. When none is installed,
// the English summary still contains every item, price and approval question.
export function spokenReply(result, mode) {
  if (mode === 'en') {
    const { cart, options, type, text } = result
    if (type === 'suggestions' && options?.length) {
      const [a, b] = options
      const intro = text.startsWith('Sounds like') ? 'Sounds like a tough day. ' : ''
      return (
        intro +
        'How about ' +
        a.name +
        ' for ₹' +
        a.price +
        '? ' +
        (b ? 'Or ' + b.name + ' for ₹' + b.price + '? Which sounds better?' : 'Shall I add it?')
      )
    }
    if (type === 'preview') {
      if (cart.external_demo)
        return (
          'This is a simulated booking at ' +
          cart.restaurant +
          '. ' +
          cart.items.map((d) => d.quantity + ' ' + d.name).join(', ') +
          '. The total is ₹' +
          cart.total +
          '. No restaurant dispatch or payment. ' +
          (cart.total > 2000 ? 'It requires two confirmations. ' : '') +
          'Should I book this test order?'
        )
      const lines = cart.items.map((d) => d.quantity + ' × ' + d.name).join(', ')
      return (
        lines +
        '. That comes to ₹' +
        cart.total +
        ', in about ' +
        cart.eta_minutes +
        ' minutes. ' +
        (cart.total > 2000 ? 'That’s over ₹2,000, so I’ll need you to confirm twice. ' : '') +
        'Should I place your order?'
      )
    }
    if (type === 'discovery' && result.selected) return result.text
    if (type === 'discovery' && !result.place?.strict && result.place?.dishes?.length) {
      const place = result.place
      return (
        'I found ' +
        place.name +
        '. ' +
        place.dishes
          .slice(0, 2)
          .map((d) => d.name + ' is ₹' + d.price)
          .join('. ') +
        '. Which restaurant would you like to explore?'
      )
    }
    return text
  }
  const mixed = mode === 'mixed'
  const c = result.cart
  if (result.type === 'discovery' && result.place) {
    const p = result.place
    const dishes = p.dishes
      ?.slice(0, 2)
      .map((d) => d.name + ' ' + d.price + ' ரூபாய்')
      .join(', ')
    return (
      p.name +
      ' உணவகத்தைக் கண்டுபிடித்தேன். ' +
      (dishes ? dishes + '. ' : '') +
      (p.strict ? 'உங்கள் உணவுக் கட்டுப்பாடுகளை இங்கு உறுதி செய்ய முடியவில்லை. ' : '') +
      'உணவக விவரங்களைத் திரையில் காட்டுகிறேன். எதைப் பார்க்க வேண்டும்?'
    )
  }
  if (result.type === 'offer') {
    const cost = result.extra.price
    return (
      (result.details ? 'இதில் பால் பொருட்கள் உள்ளன. ' : '') +
      (mixed
        ? 'Fried chicken கூட garlic yogurt dip சேர்க்கலாமா? '
        : 'பொரித்த கோழியுடன் பூண்டு தயிர் டிப் சேர்க்கலாமா? ') +
      cost +
      ' ரூபாய் கூடுதல். சேர்த்தால் மொத்தம் ' +
      (c.total + cost) +
      ' ரூபாய்.'
    )
  }
  if (result.type === 'preview') {
    const items = c.items.map((d) => d.quantity + ' ' + d.name).join(', ')
    const warning = c.total > 2000 ? ' இரண்டாயிரம் ரூபாய்க்கு மேல் என்பதால் இரண்டு முறை உறுதி செய்ய வேண்டும்.' : ''
    return (
      c.restaurant +
      ' உணவகத்தில் இருந்து ' +
      items +
      '. மொத்தம் ' +
      c.total +
      ' ரூபாய். ' +
      c.eta_minutes +
      ' நிமிடங்களில் வரும்.' +
      warning +
      (mixed ? ' Order பண்ணலாமா?' : ' ஆர்டர் செய்யலாமா?')
    )
  }
  if (result.type === 'second')
    return 'மொத்தம் ' + c.total + ' ரூபாய். மீண்டும் உறுதி செய்ய வேண்டும். ஆர்டர் செய்யலாமா?'
  if (result.type === 'placed') return 'உங்கள் ஆர்டர் பதிவாகிவிட்டது. அடுத்த தகவலை இங்கே தெரிவிக்கிறேன்.'
  if (result.type === 'paused') return 'ஆர்டர் செய்யவில்லை. உங்கள் கூடையில் மாற்றம் செய்யலாம்.'
  if (result.type === 'cancelled') return 'உங்கள் ஆர்டர் ரத்து செய்யப்பட்டது.'
  if (result.type === 'cleared') return 'கூடை இப்போது காலியாக இருக்கிறது.'
  if (result.options?.length) {
    const [a, b] = result.options
    return (
      (result.text.startsWith('Sounds like')
        ? 'இன்று உங்களுக்கு கஷ்டமான நாள் போல. சுலபமாகத் தேர்வு செய்வோம். '
        : '') +
      a.shop +
      ' உணவகத்தில் ' +
      a.name +
      ' கிடைக்கும். விலை ' +
      a.price +
      ' ரூபாய். ' +
      a.eta_minutes +
      ' நிமிடங்களில் வரும். ' +
      (b ? b.name + ' விலை ' + b.price + ' ரூபாய். எது வேண்டும்? முதலாவதா, இரண்டாவதா?' : 'இதைச் சேர்க்கலாமா?')
    )
  }
  if (result.type === 'clarify') {
    if (result.text.includes('neighbourhood')) return 'எந்தப் பகுதியில் உணவகங்களைத் தேட வேண்டும்?'
    if (result.text.includes('restaurant in mind'))
      return mixed ? 'எந்த restaurant அல்லது எந்த dish வேணும்?' : 'எந்த உணவகம் அல்லது என்ன உணவு வேண்டும்?'
    if (/spicy|sweet/.test(result.text)) return 'காரமாக வேண்டுமா, லேசாக வேண்டுமா, அல்லது இனிப்பு வேண்டுமா?'
  }
  return result.text
}
