// Everything the page fetches at run time, and therefore everything the build
// serial has to move for. analytics_compute.js is here because mapper.js
// carries a copy of it inline; templates/ because a deck template changing
// without the serial moving is the whole reason the serial exists.
// sector-selection.js because it carries the same stamp as mapper.js, and
// mapper.js warns when the two differ - which only means a stale cached copy
// if they are stamped together.
//
// run_monitor.js because mapper.js loads it on a cloud run.
//
// A brand added to the pipeline adds its fill module here. Shared by the
// stamper and by the check that the stamp is not stale, so those two cannot
// drift apart and disagree about what counts as served.
module.exports = ['mapper.js', 'sector-selection.js', 'analytics_compute.js', 'alford_pipeline.js',
                  'alford_ppt_compute.js', 'alford_deck.js',
                  'alford_deck_fill.js', 'hf_deck_fill.js',
                  'prospect_dashboard.js', 'alford_dashboard_logo.js', 'hf_dashboard_logo.js',
                  'alford_workbooks.js', 'alford_modeling.js', 'alford_maps.js',
                  'run_monitor.js',
                  'templates/'];
