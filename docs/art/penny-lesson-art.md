# Penny lesson illustrations

The earlier lesson feature was explanatory text with step transitions and a utilization bar. That did not satisfy the request for actual drawings. This revision adds eight original generated illustrations, one for each supported checked answer.

The artwork appears inline under the sourced answer, without opening a disclosure. Tapping it opens the full-resolution drawing. Additional explanation and the exact utilization example remain in an optional disclosure. Unknown/model answers still receive no invented illustration. Answer text, educational caveats and source links remain unchanged.

Assets: `web/public/illustrations/penny-lessons/*.png`. The supplied Penny character and the first budget illustration are the identity/style references. These are high-resolution storybook drawings with a cream/lilac moon setting and soft crayon/gouache texture. They are static artworks, not animated character sequences. Existing SVG mascot motion remains separate.

Generated with the built-in image-generation tool. Full prompts for the seven follow-up scenes are in `penny-lesson-prompts.json`. The first budget-scene prompt requested an original3:2 educational storybook illustration matching the supplied pink pig astronaut, sorting income coins among a house/grocery needs group, headphones/drink wants group and a savings jar, with no written labels, numbers, logos, fake controls or financial promises. Exact first prompt is recorded with the delivered artifact.

Topics: student budget, fixed/variable expenses, needs/wants, credit utilization, secured-card deposit, statement payments, emergency fund, planned automatic saving. The utilization drawing shows one coin-filled compartment and four empty compartments; the exact example remains a separately labelled $200/$1,000=20% bar. The secured-card drawing keeps a held deposit separate from purchases and the statement. Savings illustrations do not imply Cense has moved or saved money.

Images use responsive Next Image loading and dimensions to reserve layout space. Only the lesson being viewed loads its artwork. Full-size links preserve original detail. This preview-only feature stays behind the existing Penny-learning activation; no new data access, database change, production promotion or Slack message.

Undo by reverting this focused illustration commit; the prior lesson component and text remain in Git history. No saved user data is affected.
