// Everything the page fetches at run time, and therefore everything the build
// serial has to move for. analytics_compute.js is here because mapper.js
// carries a copy of it inline; templates/ because a deck template changing
// without the serial moving is the whole reason the serial exists.
//
// A brand added to the pipeline adds its fill module here. Shared by the
// stamper and by the check that the stamp is not stale, so those two cannot
// drift apart and disagree about what counts as served.
module.exports = ['mapper.js', 'analytics_compute.js', 'alford_pipeline.js',
                  'alford_ppt_compute.js', 'alford_deck.js',
                  'alford_deck_fill.js', 'hf_deck_fill.js',
                  'alford_workbooks.js', 'alford_modeling.js', 'alford_maps.js',
                  'templates/'];
