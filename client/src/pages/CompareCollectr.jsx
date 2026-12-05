import ComparePage from './ComparePage.jsx'

export default function CompareCollectr() {
  return (
    <ComparePage
      competitor="Collectr"
      path="/compare/collectr"
      title="CollectrBrief vs Collectr: 2026 Comparison"
      description="CollectrBrief vs Collectr: a weekly price brief for your watchlist versus a portfolio app for scanning and valuing a card collection. Different tools, honest comparison."
      intro="Despite the similar names, these are different products. Collectr is a portfolio app: you scan or add items and watch the total value of your collection. CollectrBrief is a weekly email: you tell it which items you follow, and it sends real sold prices and a written buy / hold / watch take every Sunday, with no app to open."
      rows={[
        { feature: 'How you use it', us: 'Set a watchlist once; a brief arrives by email every Sunday.', them: 'Open the app to scan cards, add items and view your portfolio.' },
        { feature: 'Main job', us: 'Tell you what moved on the items you follow, and what it means.', them: 'Track the total value of your collection over time.' },
        { feature: 'AI commentary', us: 'Plain-English buy / hold / watch take for each item, every week.', them: 'Values and charts; written commentary is not its focus.' },
        { feature: 'Categories', us: 'Sports cards, Pokémon, comics and coins.', them: 'Focused on trading card games and similar collectibles.' },
        { feature: 'Data sources', us: 'Real sold prices from eBay, Goldin, TCGplayer, Lelands, Fanatics Collect and other major auction houses.', them: 'Market pricing built into the app.' },
        { feature: 'Starting price', us: '$9.99/month · 14-day free trial', them: 'Free app with an optional paid Pro tier' },
      ]}
      honestTitle="When Collectr might be the better fit"
      honestBody="If you mostly collect trading card games and want fast camera scanning and a live portfolio value on your phone, Collectr is built for that and CollectrBrief is not. Many collectors use a portfolio app for the inventory and CollectrBrief for the weekly market read on the few items they are deciding about."
    />
  )
}
