// Chat can render reasoning as a separate row or inline inside a response.
export const processSelector = [
  '[data-chat-group-part="process"]', '[data-chat-group-part="reasoning"]',
  '[data-variant="think"]', '[data-slot="conversation.chat.reasoning.body"]',
].join(', ')
