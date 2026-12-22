// Leer la respuesta del modelo y la acción que trae.

export function extractReply(payload) {
  if (typeof payload?.output_text === "string") return payload.output_text.trim();
  for (const item of payload?.output || []) {
    for (const content of item?.content || []) {
      if (content?.type === "output_text" && typeof content.text === "string") {
        return content.text.trim();
      }
    }
  }
  return null;
}

export function parseAction(reply) {
  const jsonMatch = reply.match(/```json\s*\n?([\s\S]*?)\n?```/);

  if (!jsonMatch) {
    return { action: null, orderData: null, cleanReply: reply };
  }

  try {
    const parsed = JSON.parse(jsonMatch[1]);
    const cleanReply = reply.replace(/```json[\s\S]*?```/, "").trim();

    if (parsed.action === "create_order" && parsed.data) {
      return {
        action: "create_order",
        orderData: {
          customer_name: parsed.data.customer_name || "",
          customer_phone: parsed.data.customer_phone || "",
          pickup_address: parsed.data.pickup_address || "",
          dropoff_address: parsed.data.dropoff_address || "",
          items: parsed.data.items || "",
          notes: parsed.data.notes || "",
        },
        cleanReply: cleanReply || "Perfecto, voy a crear tu pedido. 👻✅",
      };
    }

    if (parsed.action === "cancel") {
      return {
        action: "cancel",
        orderData: null,
        cleanReply: cleanReply || "Entendido, pedido cancelado. ¿Necesitas algo más? 👻",
      };
    }

    return { action: null, orderData: null, cleanReply: reply };
  } catch {
    return { action: null, orderData: null, cleanReply: reply };
  }
}
