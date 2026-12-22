import { app } from './src/app.js'
app.listen(process.env.PORT || 3000, () =>
  console.log('Twiggy Genie listening at http://localhost:' + (process.env.PORT || 3000)),
)
