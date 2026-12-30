import { request } from "./client";
import { tokenStore } from "./token";

const enc = encodeURIComponent;

export const httpApi = {
  auth: {
    async login(username, password, logoutSessionId) {
      const data = await request("/auth/login", {
        method: "POST",
        body: { username, password, ...(logoutSessionId ? { logoutSessionId } : {}) },
        auth: false,
      });
      if (data.token) tokenStore.set(data.token);
      return data.user;
    },
    register: (input) =>
      request("/auth/register", { method: "POST", body: input, auth: false }),
    sendOtp: (channel, target) =>
      request("/auth/otp/send", {
        method: "POST",
        body: { channel, target },
        auth: false,
      }),
    verifyOtp: (channel, target, code) =>
      request("/auth/otp/verify", {
        method: "POST",
        body: { channel, target, code },
        auth: false,
      }),
    me: () => request("/auth/me"),
    async logout() {
      try {
        await request("/auth/logout", { method: "POST" });
      } finally {
        tokenStore.clear();
      }
    },
    deleteAccount: (password) =>
      request("/auth/delete-account", { method: "POST", body: { password } }),
    changePassword: (currentPassword, newPassword) =>
      request("/auth/change-password", {
        method: "POST",
        body: { currentPassword, newPassword },
      }),
  },

  packages: {
    list: () => request("/packages", { auth: false }),
    order: (input) => request("/orders", { method: "POST", body: input, auth: false }),
    verify: (orderId, body) =>
      request(`/orders/${enc(orderId)}/verify`, { method: "POST", body, auth: false }),
  },

  contact: {
    send: (input) => request("/contact", { method: "POST", body: input, auth: false }),
  },

  admin: {
    orders: (query) => request("/admin-portal/orders", { query }),
    setOrderStatus: (id, status) =>
      request(`/admin-portal/orders/${enc(id)}`, { method: "PUT", body: { status } }),
    enquiries: (query) => request("/admin-portal/enquiries", { query }),
    setEnquiryStatus: (id, status) =>
      request(`/admin-portal/enquiries/${enc(id)}`, { method: "PUT", body: { status } }),
    dashboard: () => request("/admin-portal/dashboard"),
    users: (query) => request("/admin-portal/users", { query }),
    approveUser: (id) =>
      request(`/admin-portal/users/${enc(id)}/approve`, { method: "POST" }),
    rejectUser: (id, reason) =>
      request(`/admin-portal/users/${enc(id)}/reject`, {
        method: "POST",
        body: { reason },
      }),
    subAccounts: (ownerId) => request(`/admin-portal/users/${enc(ownerId)}/sub-accounts`),
    createSubAccount: (ownerId, body) =>
      request(`/admin-portal/users/${enc(ownerId)}/sub-accounts`, {
        method: "POST",
        body,
      }),
    setSubAccountLimit: (ownerId, limit) =>
      request(`/admin-portal/users/${enc(ownerId)}/sub-account-limit`, {
        method: "PUT",
        body: { limit },
      }),
    updateSubAccount: (id, body) =>
      request(`/admin-portal/sub-accounts/${enc(id)}`, { method: "PATCH", body }),
    removeSubAccount: (id) =>
      request(`/admin-portal/sub-accounts/${enc(id)}`, { method: "DELETE" }),
    viewers: () => request("/admin-portal/viewers"),
    createViewer: (body) => request("/admin-portal/viewers", { method: "POST", body }),
    updateViewer: (id, body) =>
      request(`/admin-portal/viewers/${enc(id)}`, { method: "PATCH", body }),
    removeViewer: (id) =>
      request(`/admin-portal/viewers/${enc(id)}`, { method: "DELETE" }),
    plants: () => request("/admin-portal/plants"),
    setPlantLocation: (id, state, district) =>
      request(`/admin-portal/plants/${enc(id)}/location`, {
        method: "PUT",
        body: { state, district },
      }),
    gateways: (query) => request("/admin-portal/gateways", { query }),
    rotateKey: (id, remarks) =>
      request(`/admin-portal/gateways/${enc(id)}/rotate-key`, {
        method: "POST",
        body: { remarks },
      }),
    setGatewayPlant: (id, name) =>
      request(`/admin-portal/gateways/${enc(id)}/plant`, {
        method: "PUT",
        body: { name },
      }),
    assignments: (query) => request("/admin-portal/assignments", { query }),
    assign: (userId, gatewayId, remarks) =>
      request("/admin-portal/assignments", {
        method: "POST",
        body: { userId: Number(userId), gatewayId, remarks },
      }),
    connect: (id, remarks) =>
      request(`/admin-portal/assignments/${enc(id)}/connect`, {
        method: "POST",
        body: { remarks },
      }),
    disconnect: (id, remarks) =>
      request(`/admin-portal/assignments/${enc(id)}/disconnect`, {
        method: "POST",
        body: { remarks },
      }),
    gatewayMachines: (id) => request(`/admin-portal/gateways/${enc(id)}/machines`),
    gatewayRaw: (id, after = 0) =>
      request(`/admin-portal/gateways/${enc(id)}/raw`, { query: { after } }),
    updateMachine: (id, patch) =>
      request(`/admin-portal/machines/${enc(id)}`, { method: "PUT", body: patch }),
    auditLog: (query) => request("/admin-portal/audit-log", { query }),
  },

  plants: {
    list: (opts) => request("/plants", opts),
    mills: (opts) => request("/mills", opts),
    rename: (name, newName) =>
      request("/plants/rename", { method: "POST", body: { name, newName } }),
  },

  machines: {
    list: (plant, opts) => request("/machines", { ...opts, query: { plant } }),
    usage: (plant, range, opts) =>
      request("/machines/usage", { ...opts, query: { plant, range } }),
    trend: (id, hours, opts) =>
      request(`/machines/${enc(id)}/trend`, { ...opts, query: { hours } }),
    summary: (id, hours, opts) =>
      request(`/machines/${enc(id)}/summary`, { ...opts, query: { hours } }),
    update: (id, patch) =>
      request(`/machines/${enc(id)}`, { method: "PUT", body: patch }),
  },

  alerts: {
    list: (plant, opts) => request("/alerts", { ...opts, query: { plant } }),
  },

  reports: {
    forecast: (plant, range, opts) =>
      request("/reports/forecast", { ...opts, query: { plant, range } }),
    timeline: (plant, date, opts) =>
      request("/reports/timeline", { ...opts, query: { plant, date } }),
    analytics: (plant, range, machineId, opts) =>
      request("/reports/analytics", { ...opts, query: { plant, range, machineId } }),
  },

  thresholds: {
    list: () => request("/thresholds"),
    save: (t) =>
      t.id
        ? request(`/thresholds/${enc(t.id)}`, { method: "PUT", body: t })
        : request("/thresholds", { method: "POST", body: t }),
    remove: (id) => request(`/thresholds/${enc(id)}`, { method: "DELETE" }),
  },

  push: {
    config: () => request("/push/config"),
    subscribe: (body) => request("/push/subscribe", { method: "POST", body }),
    unsubscribe: (body) => request("/push/unsubscribe", { method: "POST", body }),
    test: (body) => request("/push/test", { method: "POST", body }),
  },

  notifications: {
    get: () => request("/settings/notifications"),
    save: (n) => request("/settings/notifications", { method: "PUT", body: n }),
  },
};
