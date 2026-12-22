import { check, random, save, read, authenticate } from './store.js'
import { allowed, tools, cart } from './commerce.js'
import { z } from 'zod'

// Separate capability namespace from bearer sessions. Guests only see menu fields.
export function groups(app) {
  app.post('/api/share', async (req, res) => {
    let account = req.account
    const key = random()
    const original = account.user.share?.key
    const restaurant_id = cart(account.user).items[0]?.restaurant_id
    check(restaurant_id, 'Add one dish to choose the restaurant first.')
    // Re-read after a write conflict. Never transfer an invite to a changed restaurant.
    for (let attempt = 0; attempt < 3; attempt++) {
      const { user, id } = account
      check(
        restaurant_id === cart(user).items[0]?.restaurant_id && user.share?.key === original,
        'Group changed. Please refresh.',
        409,
      )
      user.share = { key, restaurant_id, until: Date.now() + 30 * 60000 }
      try {
        await save(account)
        return res.json({ invite: id + '.' + key })
      } catch (e) {
        if (e.status !== 409 || attempt === 2) throw e
        await new Promise((r) => setTimeout(r, 1100))
        account = await authenticate(req.get('authorization'))
      }
    }
  })
  app.delete('/api/share', async (req, res) => {
    delete req.account.user.share
    await save(req.account)
    res.json({ ok: true })
  })
  app.post('/api/group', async (req, res) => {
    const { invite, dish_id, quantity } = z
      .object({
        invite: z.string().regex(/^[a-f0-9]{64}\.[a-f0-9]{64}$/),
        dish_id: z
          .string()
          .regex(/^D\d{4}$/)
          .optional(),
        quantity: z.number().int().min(1).max(10).default(1),
      })
      .strict()
      .parse(req.body)
    const [id, key] = invite.split('.')
    const owner = await read(id)
    const share = owner?.user.share
    check(
      share?.key === key && share.until > Date.now(),
      'This invitation has expired or was closed.',
      403,
    )
    const current = cart(owner.user)
    const { restaurant, dishes } = tools.get_menu.run(owner.user, { restaurant_id: share.restaurant_id })
    const guest = req.account.user.profile
    const choices = dishes.filter(
      (d) => allowed(d, guest) && d.price <= Math.min(guest.budget, current.budget - current.total),
    )
    if (dish_id) {
      const selected = choices.find((d) => d.id === dish_id)
      check(
        selected && selected.price * quantity <= guest.budget,
        'That item or quantity is unavailable within the group preferences.',
      )
      tools.add_to_cart.run(owner.user, { dish_id, quantity })
      await save(owner)
      return res.json({ added: selected.name })
    }
    res.json({ name: restaurant.name, city: restaurant.city, dishes: choices })
  })
}
