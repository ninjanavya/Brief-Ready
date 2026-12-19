/**
 * Converts generated clarification questions into a formatted, client-ready
 * follow-up message using exact question wording in its original order.
 */
export function formatClientFollowUpMessage(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return ''
  }

  const numberedQuestions = questions
    .map((item, index) => `${index + 1}. ${item?.question ?? ''}`)
    .join('\n')

  return [
    'Hi,',
    '',
    "Thank you for sharing your project requirements. Before we proceed, I'd like to clarify a few points to ensure we're aligned on the scope and expectations.",
    '',
    numberedQuestions,
    '',
    'Your answers will help us define the project scope more accurately.',
    '',
    'Looking forward to your response.',
    '',
    'Best regards',
  ].join('\n')
}

/**
 * Resolves visibility and disabled state for the Copy Client Message action.
 */
export function resolveClientMessageActionState({ questions, isLoading }) {
  const hasQuestions = Array.isArray(questions) && questions.length > 0
  return {
    showButton: hasQuestions,
    disabled: Boolean(isLoading) || !hasQuestions,
  }
}

/**
 * Copies the formatted follow-up message from current questions to the clipboard,
 * updating UI feedback only after the clipboard operation resolves or fails.
 */
export async function copyClientFollowUpMessage({
  questions,
  writeText = globalThis.navigator?.clipboard?.writeText?.bind(
    globalThis.navigator?.clipboard,
  ),
  onStatusChange,
  onErrorChange,
  isCurrentAttempt = () => true,
}) {
  const message = formatClientFollowUpMessage(questions)
  if (!message) {
    if (isCurrentAttempt()) {
      onStatusChange?.('error')
      onErrorChange?.('No clarification questions are available to copy.')
    }
    return { ok: false, message: '' }
  }

  if (typeof writeText !== 'function') {
    if (isCurrentAttempt()) {
      onStatusChange?.('error')
      onErrorChange?.(
        'Clipboard access is unavailable in this browser context. You can select and copy the message below manually.',
      )
    }
    return { ok: false, message }
  }

  try {
    await writeText(message)
    if (isCurrentAttempt()) {
      onErrorChange?.('')
      onStatusChange?.('copied')
    }
    return { ok: true, message }
  } catch (err) {
    if (isCurrentAttempt()) {
      onStatusChange?.('error')
      onErrorChange?.(
        err?.message ||
          'Clipboard write was blocked or failed. You can select and copy the message below manually.',
      )
    }
    return { ok: false, message }
  }
}
