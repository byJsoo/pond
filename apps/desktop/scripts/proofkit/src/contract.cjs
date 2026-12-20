/** Runtime checks for the small scenario contract shared by proof adapters. */
const SCENARIO_CONTEXT_METHODS = [
  'eval',
  'wait',
  'waitFor',
  'navigate',
  'click',
  'mouse',
  'key',
  'type',
  'drag',
  'shot',
  'record',
]

function assertScenarioContext(context, label = 'proof scenario context') {
  const missing = SCENARIO_CONTEXT_METHODS.filter(name => typeof context?.[name] !== 'function')
  if (missing.length) {
    throw new Error(`${label} is missing required method${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}`)
  }
  return context
}

module.exports = {
  SCENARIO_CONTEXT_METHODS,
  assertScenarioContext,
}
