// Crear y editar pedidos.
import db from "../../db/database.js";
import { requireAuth, requireRole } from "../auth.js";
import { haversineDistance, estimateTime, getRoute } from "../utils.js";
import { notifyAdmins } from "../notifications.js";
import { logActivity } from "../activity.js";
import { sendPush } from "../push.js";

export function registrarCrear(router, io, ayudas) {
  const { generateCode, getDeliveryFare, normalizePhone } = ayudas;

  // ─── POST /api/orders ─────────────────────────────────────────────────────

  router.post("/", requireAuth, async (req, res) => {
    if (req.user.role !== "admin" && req.user.role !== "restaurant") {
      return res.status(403).json({ error: "No autorizado" });
    }
    const {
      customer_name,
      customer_phone,
      dropoff_address,
      dropoff_lat,
      dropoff_lng,
      items,
      notes,
      amount,
      payment_method,
      scheduled_at,
      branch_id,
    } = req.body || {};

    // Pickup: restaurants always pick up from their own registered location
    let pickup_address = req.body.pickup_address;
    let pickup_lat = req.body.pickup_lat;
    let pickup_lng = req.body.pickup_lng;
    let restaurant_id = null;
    if (req.user.role === "restaurant") {
      const prof = await db.get(
        "SELECT u.name, r.address, r.lat, r.lng FROM users u JOIN restaurants r ON r.user_id = u.id WHERE u.id = ?",
        [req.user.id]
      );
      restaurant_id = req.user.id;
      pickup_address = (prof && (prof.address || prof.name)) || pickup_address;
      pickup_lat = prof ? prof.lat : pickup_lat;
      pickup_lng = prof ? prof.lng : pickup_lng;
    }

    if (req.user.role === "admin" && req.body.restaurant_id != null) {
      const requested = Number(req.body.restaurant_id);
      if (!Number.isSafeInteger(requested) || !await db.get("SELECT user_id FROM restaurants WHERE user_id = ?", [requested]))
        return res.status(400).json({error:"Restaurante no registrado"});
      restaurant_id = requested;
    }
    if (!customer_name) {
      return res.status(400).json({ error: "El nombre del cliente es obligatorio" });
    }

    let initialDriver = null;
    if (req.body.initial_driver_id != null) {
      initialDriver = Number(req.body.initial_driver_id);
      if (req.user.role !== "admin") return res.status(403).json({error:"Solo despacho puede asignar"});
      if (!Number.isSafeInteger(initialDriver) || !await db.get("SELECT user_id FROM drivers WHERE user_id=? AND status!='offline'",[initialDriver]))
        return res.status(400).json({error:"El repartidor ya no está disponible"});
    }
    // Normalize phone to +57 format
    const normalizedPhone = normalizePhone(customer_phone);

    // Retry loop to handle code collisions (UNIQUE constraint on code)
    const MAX_RETRIES = 5;
    let order = null;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const code = generateCode();
      try {
        const info = await db.run(
          `INSERT INTO orders (code, customer_name, customer_phone, pickup_address, pickup_lat, pickup_lng,
                               dropoff_address, dropoff_lat, dropoff_lng, items, notes, amount, payment_method, restaurant_id,driver_id,status,assigned_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            code,
            customer_name,
            normalizedPhone,
            pickup_address || "",
            pickup_lat || null,
            pickup_lng || null,
            dropoff_address || "",
            dropoff_lat || null,
            dropoff_lng || null,
            items || null,
            notes || null,
            amount || getDeliveryFare(),
            payment_method || "cash", restaurant_id,initialDriver,initialDriver ? "assigned" : "pending",initialDriver ? new Date().toISOString() : null,
          ]
        );
        order = await db.get("SELECT * FROM orders WHERE id = ?", [info.lastInsertRowid]);
        break;
      } catch (err) {
        // UNIQUE constraint violation on code -> retry with a new code
        const isUnique =
          err.code === "23505" ||
          (err.message && (err.message.includes("UNIQUE") || err.message.toLowerCase().includes("duplicate")));
        if (isUnique) {
          if (attempt === MAX_RETRIES - 1) {
            return res.status(500).json({ error: "No se pudo generar un codigo unico para la orden" });
          }
          continue;
        }
        console.error("Error creating order:", err.message);
        return res.status(500).json({ error: "Error al crear la orden" });
      }
    }

    // Calculate estimated distance and time if coordinates are provided.
    // Prefer the real road route (OSRM); fall back to straight-line estimate.
    if (pickup_lat && pickup_lng && dropoff_lat && dropoff_lng) {
      let distance, minutes;
      const route = await getRoute(pickup_lat, pickup_lng, dropoff_lat, dropoff_lng);
      if (route) {
        distance = route.distanceKm;
        minutes = route.minutes;
      } else {
        distance = haversineDistance(pickup_lat, pickup_lng, dropoff_lat, dropoff_lng);
        minutes = estimateTime(distance);
      }
      await db.run("UPDATE orders SET estimated_distance_km = ?, estimated_minutes = ? WHERE id = ?", [
        Math.round(distance * 100) / 100,
        Math.round(minutes * 10) / 10,
        order.id,
      ]);
      order = await db.get("SELECT * FROM orders WHERE id = ?", [order.id]);
    }

    // Optional scheduled time
    if (scheduled_at) {
      await db.run("UPDATE orders SET scheduled_at = ? WHERE id = ?", [scheduled_at, order.id]);
      order = await db.get("SELECT * FROM orders WHERE id = ?", [order.id]);
    }

    // Optional branch
    if (branch_id) {
      await db.run("UPDATE orders SET branch_id = ? WHERE id = ?", [branch_id, order.id]);
      order = await db.get("SELECT * FROM orders WHERE id = ?", [order.id]);
    }

    // Emit to admins
    io.to("admins").emit("order:new", order);
    notifyAdmins(io, "order_new", order);
    logActivity(req.user, "order_created", "Pedido " + order.code + " creado");

    // Emit to ALL online drivers so they can compete to accept it
    if (initialDriver) {
      io.to(`driver:${initialDriver}`).emit("order:assigned",order);
      sendPush(initialDriver,{title:"Pedido asignado",body:order.code,url:"/driver.html"});
    } else io.to("drivers").emit("order:available", order);

    // Push to all admins
    db.all("SELECT id FROM users WHERE role = 'admin'").then((admins) => {
      admins.forEach((a) => sendPush(a.id, { title: "Nuevo pedido", body: order.code + " - " + order.customer_name, url: "/" }));
    }).catch(() => {});

    // Push to all online drivers
    if (!initialDriver) db.all("SELECT user_id as id FROM drivers WHERE status = 'available'").then((onlineDrivers) => {
      onlineDrivers.forEach((d) => sendPush(d.id, { title: "Nuevo pedido disponible!", body: order.code + " - " + (order.dropoff_address || "Aceptar para ver detalles"), url: "/driver.html" }));
    }).catch(() => {});

    res.status(201).json(order);
  });

  // ─── PUT /api/orders/:id ───────────────────────────────────────────────────

  router.put("/:id", requireAuth, requireRole("admin"), async (req, res) => {
    const existing = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    if (!existing) return res.status(404).json({ error: "Orden no encontrada" });

    const {
      customer_name,
      customer_phone,
      pickup_address,
      pickup_lat,
      pickup_lng,
      dropoff_address,
      dropoff_lat,
      dropoff_lng,
      items,
      notes,
      amount,
      payment_method,
    } = req.body || {};

    await db.run(
      `UPDATE orders SET
         customer_name = COALESCE(?, customer_name),
         customer_phone = COALESCE(?, customer_phone),
         pickup_address = COALESCE(?, pickup_address),
         pickup_lat = COALESCE(?, pickup_lat),
         pickup_lng = COALESCE(?, pickup_lng),
         dropoff_address = COALESCE(?, dropoff_address),
         dropoff_lat = COALESCE(?, dropoff_lat),
         dropoff_lng = COALESCE(?, dropoff_lng),
         items = COALESCE(?, items),
         notes = COALESCE(?, notes),
         amount = COALESCE(?, amount),
         payment_method = COALESCE(?, payment_method)
       WHERE id = ?`,
      [
        customer_name || null,
        customer_phone || null,
        pickup_address || null,
        pickup_lat || null,
        pickup_lng || null,
        dropoff_address || null,
        dropoff_lat || null,
        dropoff_lng || null,
        items || null,
        notes || null,
        amount != null ? amount : null,
        payment_method || null,
        req.params.id,
      ]
    );

    const order = await db.get("SELECT * FROM orders WHERE id = ?", [req.params.id]);
    res.json(order);
  });
}
