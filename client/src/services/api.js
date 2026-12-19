import { API_BASE_URL } from '../config/apiConfig';

const API_BASE = API_BASE_URL;

const dispatchNotificationUpdate = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('borrowhub:notifications-changed'));
  }
};

const readApiError = async (res, fallback) => {
  const data = await res.json().catch(() => ({}));

  const error = new Error(data.error || fallback);

  error.status = res.status;
  if (data.code) error.code = data.code;
  if (data.retryAfter) error.retryAfter = data.retryAfter;
  if (data.email) error.email = data.email;
  if (data.requiresEmailVerification !== undefined) {
    error.requiresEmailVerification = data.requiresEmailVerification;
  }

  return error;
};

const getAuthHeaders = () => {
  const token = localStorage.getItem('borrowhub_token');

  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
};

const requestJson = async (path, options = {}, fallback = 'Request failed') => {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...getAuthHeaders(),
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    throw await readApiError(res, fallback);
  }
  return res.json();
};

export const resolveImageUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('/uploads/')) {
    const backendRoot = API_BASE.replace(/\/api\/?$/, '');
    return `${backendRoot}${url}`;
  }
  return url;
};

export const api = {
  // Auth
  async login(email, password) {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    if (!res.ok) {
      throw await readApiError(res, 'Login failed');
    }
    return res.json();
  },

  async register(data) {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      throw await readApiError(res, 'Registration failed');
    }
    return res.json();
  },

  async getMe() {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch user profile');
    return res.json();
  },

  async updateProfile(data) {
    const res = await fetch(`${API_BASE}/auth/profile`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw await readApiError(res, 'Failed to update profile');
    return res.json();
  },

  async changePassword(data) {
    const res = await fetch(`${API_BASE}/auth/change-password`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw await readApiError(res, 'Failed to change password');
    return res.json();
  },

  async resendVerification(email = '') {
    const res = await fetch(`${API_BASE}/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email || '' })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to send verification email');
    return res.json();
  },

  async verifyEmail(token) {
    const res = await fetch(`${API_BASE}/auth/verify-email/${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    if (!res.ok) throw await readApiError(res, 'Failed to verify email');
    return res.json();
  },

  async forgotPassword(email) {
    const res = await fetch(`${API_BASE}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to request password reset');
    return res.json();
  },

  async resetPassword(token, password) {
    const res = await fetch(`${API_BASE}/auth/reset-password/${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to reset password');
    return res.json();
  },

  async getUsers() {
    const res = await fetch(`${API_BASE}/auth/users`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error('Failed to fetch users');
    return res.json();
  },

  async updateUserLocation(locationPayload) {
    const res = await fetch(`${API_BASE}/auth/location`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(locationPayload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to update preferred location');
    }
    return res.json();
  },

  // Location & Geocoding
  async searchLocations(query, limit = 5) {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    const res = await fetch(`${API_BASE}/location/search?${params.toString()}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) {
      throw await readApiError(res, 'Location search failed');
    }
    return res.json();
  },

  async reverseGeocode(lat, lng) {
    const params = new URLSearchParams({ lat: String(lat), lng: String(lng) });
    const res = await fetch(`${API_BASE}/location/reverse?${params.toString()}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) {
      throw await readApiError(res, 'Reverse geocoding failed');
    }
    return res.json();
  },

  async getNearbyEquipment(params = {}) {
    const query = new URLSearchParams();
    if (params.lat !== undefined) query.append('lat', String(params.lat));
    if (params.lng !== undefined) query.append('lng', String(params.lng));
    if (params.radius !== undefined) query.append('radius', String(params.radius));
    if (params.search) query.append('search', params.search);
    if (params.category && params.category !== 'All' && params.category !== 'all') {
      query.append('category', params.category);
    }
    if (params.maxPrice) query.append('maxPrice', String(params.maxPrice));
    if (params.instantBook) query.append('instantBook', 'true');
    if (params.condition && params.condition !== 'all') query.append('condition', params.condition);
    if (params.sortBy) query.append('sortBy', params.sortBy);
    if (params.page) query.append('page', String(params.page));
    if (params.limit) query.append('limit', String(params.limit));

    const res = await fetch(`${API_BASE}/equipment/nearby?${query.toString()}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) {
      throw await readApiError(res, 'Failed to fetch nearby equipment listings');
    }
    return res.json();
  },

  // Equipment
  async getEquipment(params = {}) {
    const query = new URLSearchParams();
    if (params.search) query.append('search', params.search);
    if (params.category && params.category !== 'All' && params.category !== 'all') query.append('category', params.category);
    if (params.maxPrice) query.append('maxPrice', params.maxPrice);
    if (params.instantBook) query.append('instantBook', 'true');
    if (params.lender) query.append('lender', params.lender);
    if (params.location) query.append('location', params.location);
    if (params.page) query.append('page', params.page);
    if (params.limit) query.append('limit', params.limit);

    const qs = query.toString();
    const url = `${API_BASE}/equipment${qs ? `?${qs}` : ''}`;
    const hasToken = typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('borrowhub_token'));
    const res = await fetch(url, {
      headers: hasToken || params.lender ? getAuthHeaders() : undefined
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch equipment listings');
    return res.json();
  },

  async getEquipmentById(id) {
    const res = await fetch(`${API_BASE}/equipment/${id}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch equipment details');
    return res.json();
  },

  async createEquipment(data) {
    const res = await fetch(`${API_BASE}/equipment`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      throw await readApiError(res, 'Failed to create equipment');
    }
    return res.json();
  },

  async updateEquipment(id, data) {
    const res = await fetch(`${API_BASE}/equipment/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to update equipment');
    }
    return res.json();
  },

  async deleteEquipment(id) {
    const res = await fetch(`${API_BASE}/equipment/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to delete equipment');
    }
    return res.json();
  },

  // Wishlist
  async getWishlist({ page = 1, limit = 12 } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    const res = await fetch(`${API_BASE}/wishlist?${query.toString()}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch wishlist');
    return res.json();
  },

  async addToWishlist(equipmentId) {
    const res = await fetch(`${API_BASE}/wishlist/${encodeURIComponent(equipmentId)}`, {
      method: 'POST',
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to save equipment to wishlist');
    return res.json();
  },

  async removeFromWishlist(equipmentId) {
    const res = await fetch(`${API_BASE}/wishlist/${encodeURIComponent(equipmentId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to remove equipment from wishlist');
    return res.json();
  },

  async getWishlistStatus(equipmentId) {
    const res = await fetch(`${API_BASE}/wishlist/status/${encodeURIComponent(equipmentId)}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch wishlist status');
    return res.json();
  },

  async getNotifications({ page = 1, limit = 20, type = '', unread } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (type) query.set('type', type);
    if (unread !== undefined) query.set('unread', String(unread));
    const res = await fetch(`${API_BASE}/notifications?${query}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch notifications');
    return res.json();
  },

  async getUnreadNotificationCount() {
    const res = await fetch(`${API_BASE}/notifications/unread-count`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch unread notifications');
    return res.json();
  },

  async markNotificationRead(notificationId) {
    const res = await fetch(`${API_BASE}/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to mark notification as read');
    const data = await res.json();
    dispatchNotificationUpdate();
    return data;
  },

  async markAllNotificationsRead() {
    const res = await fetch(`${API_BASE}/notifications/read-all`, {
      method: 'PATCH',
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to mark notifications as read');
    const data = await res.json();
    dispatchNotificationUpdate();
    return data;
  },

  async deleteNotification(notificationId) {
    const res = await fetch(`${API_BASE}/notifications/${encodeURIComponent(notificationId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to delete notification');
    const data = await res.json();
    dispatchNotificationUpdate();
    return data;
  },

  // Reviews
  async createReview(data) {
    const res = await fetch(`${API_BASE}/reviews`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw await readApiError(res, 'Failed to submit review');
    return res.json();
  },

  async getEquipmentReviews(equipmentId, { page = 1, limit = 10 } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    const res = await fetch(`${API_BASE}/reviews/equipment/${encodeURIComponent(equipmentId)}?${query}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch equipment reviews');
    return res.json();
  },

  async getUserReviews(userId, { page = 1, limit = 10 } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    const res = await fetch(`${API_BASE}/reviews/user/${encodeURIComponent(userId)}?${query}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch user reviews');
    return res.json();
  },

  async getBookingReviews(bookingId) {
    const res = await fetch(`${API_BASE}/reviews/booking/${encodeURIComponent(bookingId)}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch booking reviews');
    return res.json();
  },

  async updateReview(reviewId, data) {
    const res = await fetch(`${API_BASE}/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw await readApiError(res, 'Failed to update review');
    return res.json();
  },

  async deleteReview(reviewId) {
    const res = await fetch(`${API_BASE}/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to delete review');
    return res.json();
  },

  async moderateReview(reviewId, hidden, reason) {
    const res = await fetch(`${API_BASE}/reviews/${encodeURIComponent(reviewId)}/moderate`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ hidden, reason })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to moderate review');
    return res.json();
  },

  // Admin
  async getAdminOverview() {
    const res = await fetch(`${API_BASE}/admin/overview`, { headers: getAuthHeaders() });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch admin overview');
    return res.json();
  },

  async getAdminUsers({ page = 1, limit = 20, role = '', search = '', status = '' } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (role) query.set('role', role);
    if (search) query.set('search', search);
    if (status) query.set('status', status);
    const res = await fetch(`${API_BASE}/admin/users?${query}`, { headers: getAuthHeaders() });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch admin users');
    return res.json();
  },

  async getAdminUserDetails(userId) {
    const res = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(userId)}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch user details');
    return res.json();
  },

  async setAdminUserSuspension(userId, isSuspended, reason = '') {
    const res = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(userId)}/suspension`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isSuspended, reason })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to update user suspension');
    return res.json();
  },

  async getAdminListings({ page = 1, limit = 20 } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    const res = await fetch(`${API_BASE}/admin/listings?${query}`, { headers: getAuthHeaders() });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch admin listings');
    return res.json();
  },

  async setAdminListingAvailability(listingId, isAvailable) {
    const res = await fetch(`${API_BASE}/admin/listings/${encodeURIComponent(listingId)}/availability`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isAvailable })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to update listing availability');
    return res.json();
  },

  async setAdminListingModeration(listingId, status, reason = '') {
    const res = await fetch(`${API_BASE}/admin/listings/${encodeURIComponent(listingId)}/moderation`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ status, reason })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to update listing moderation');
    return res.json();
  },

  async getAdminBookings({ page = 1, limit = 20, status = '' } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) query.set('status', status);
    const res = await fetch(`${API_BASE}/admin/bookings?${query}`, { headers: getAuthHeaders() });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch admin bookings');
    return res.json();
  },

  async getAdminReports({ page = 1, limit = 20, status = '' } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) query.set('status', status);
    const res = await fetch(`${API_BASE}/admin/reports?${query}`, { headers: getAuthHeaders() });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch admin reports');
    return res.json();
  },

  async updateAdminReport(reportId, status, adminNotes = '') {
    const res = await fetch(`${API_BASE}/admin/reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ status, adminNotes })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to update report');
    return res.json();
  },

  async getAdminAuditLogs({ page = 1, limit = 20, entityType = '' } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (entityType) query.set('entityType', entityType);
    const res = await fetch(`${API_BASE}/admin/audit-logs?${query}`, { headers: getAuthHeaders() });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch audit history');
    return res.json();
  },

  async getAdminReviews({ page = 1, limit = 20 } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    const res = await fetch(`${API_BASE}/admin/reviews?${query}`, { headers: getAuthHeaders() });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch admin reviews');
    return res.json();
  },

  async submitReport(data) {
    const res = await fetch(`${API_BASE}/reports`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw await readApiError(res, 'Failed to submit report');
    return res.json();
  },

  async getMyReports() {
    const res = await fetch(`${API_BASE}/reports/mine`, { headers: getAuthHeaders() });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch your reports');
    return res.json();
  },

  // Upload
  async uploadImage(file) {
    const formData = new FormData();
    formData.append('image', file);
    const token = localStorage.getItem('borrowhub_token');
    const res = await fetch(`${API_BASE}/upload`, {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: formData
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to upload image');
    }
    return res.json();
  },

  // Bookings
  async getBookings(role) {
    const url = `${API_BASE}/bookings${role ? `?role=${role}` : ''}`;
    const res = await fetch(url, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('Failed to fetch bookings');
    return res.json();
  },

  async getBookingById(id) {
    const res = await fetch(`${API_BASE}/bookings/${id}`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('Failed to fetch booking');
    return res.json();
  },

  async createBooking(data) {
    const res = await fetch(`${API_BASE}/bookings`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      throw await readApiError(res, 'Failed to create booking');
    }
    const booking = await res.json();
    dispatchNotificationUpdate();
    return booking;
  },

  async updateBookingStatus(id, updateData) {
    const res = await fetch(`${API_BASE}/bookings/${id}/status`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(updateData)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to update booking status');
    }
    const booking = await res.json();
    dispatchNotificationUpdate();
    return booking;
  },

  // Messages
  async getMessages(withUser, bookingId, { page = 1, limit = 50, after, before, beforeId } = {}) {
    const query = new URLSearchParams();
    if (withUser) query.append('withUser', withUser);
    if (bookingId) query.append('bookingId', bookingId);
    query.set('page', String(page));
    query.set('limit', String(limit));
    if (after) query.set('after', after);
    if (before) query.set('before', before);
    if (beforeId) query.set('beforeId', beforeId);
    const qs = query.toString();
    const res = await fetch(`${API_BASE}/messages${qs ? `?${qs}` : ''}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch messages');
    return res.json();
  },

  async sendMessage(data) {
    const res = await fetch(`${API_BASE}/messages`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to send message');
    }
    return res.json();
  },

  async getConversations({ page = 1, limit = 50 } = {}) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    const res = await fetch(`${API_BASE}/messages/conversations?${query}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch conversations');
    return res.json();
  },

  async getUnreadMessageCount() {
    const res = await fetch(`${API_BASE}/messages/unread-count`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw await readApiError(res, 'Failed to fetch unread messages');
    return res.json();
  },

  async markConversationRead(recipientId, bookingId) {
    const res = await fetch(`${API_BASE}/messages/read`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ recipientId, ...(bookingId ? { bookingId } : {}) })
    });
    if (!res.ok) throw await readApiError(res, 'Failed to mark messages as read');
    return res.json();
  },

  // Stats & Digest Subscription
  async getStats() {
    const res = await fetch(`${API_BASE}/stats`);
    if (!res.ok) throw new Error('Failed to fetch stats');
    return res.json();
  },

  async subscribeDigest(email) {
    const res = await fetch(`${API_BASE}/stats/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(data.error || 'Subscription failed');
      error.status = res.status;
      error.alreadySubscribed = Boolean(data.alreadySubscribed);
      throw error;
    }
    return data;
  },

  // AI
  async planProject(projectDescription, budget) {
    const res = await fetch(`${API_BASE}/ai/plan`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ projectDescription, budget })
    });
    if (!res.ok) {
      throw await readApiError(res, 'Failed to generate AI plan');
    }
    return res.json();
  },

  async suggestSmartPrice(payload) {
    const res = await fetch(`${API_BASE}/ai/smart-price`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      throw await readApiError(res, 'Failed to calculate smart price suggestion');
    }
    return res.json();
  },

  async moderateUser(userId, trustTier) {
    const res = await fetch(`${API_BASE}/admin/users/${encodeURIComponent(userId)}/moderation`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ trustTier })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to update user tier');
    return data;
  },

  async moderateEquipmentAvailability(equipmentId, isAvailable) {
    const res = await fetch(`${API_BASE}/admin/equipment/${encodeURIComponent(equipmentId)}/availability`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isAvailable })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to update equipment visibility');
    return data;
  },

  // RAG & Multi-Agent AI Marketplace
  ragSearch(payload) {
    return requestJson(
      '/ai/rag/search',
      { method: 'POST', body: JSON.stringify(payload || {}) },
      'Failed to run semantic equipment search'
    );
  },

  borrowerAgentChat(payload) {
    return requestJson(
      '/ai/agent/chat',
      { method: 'POST', body: JSON.stringify(payload || {}) },
      'Failed to contact Borrower AI Agent'
    );
  },

  getAgentTools() {
    return requestJson('/agent/tools', { method: 'GET' }, 'Failed to fetch AI agent tools');
  },

  getAgentConfiguration(equipmentId) {
    const query = equipmentId ? `?equipmentId=${encodeURIComponent(equipmentId)}` : '';
    return requestJson(
      `/agent/configuration${query}`,
      { method: 'GET' },
      'Failed to load Lender AI Agent configuration'
    );
  },

  updateAgentConfiguration(payload) {
    return requestJson(
      '/agent/configuration',
      { method: 'PUT', body: JSON.stringify(payload || {}) },
      'Failed to save Lender AI Agent configuration'
    );
  },

  evaluateOfferDraft(payload) {
    return requestJson(
      '/agent/evaluate-offer',
      { method: 'POST', body: JSON.stringify(payload || {}) },
      'Failed to evaluate offer against policy'
    );
  },

  getAgentActivity(params = {}) {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    const qs = search.toString() ? `?${search.toString()}` : '';
    return requestJson(`/agent/activity${qs}`, { method: 'GET' }, 'Failed to fetch agent activity');
  },

  startNegotiation(payload) {
    return requestJson(
      '/negotiations',
      { method: 'POST', body: JSON.stringify(payload || {}) },
      'Failed to start AI negotiation'
    );
  },

  getNegotiations(params = {}) {
    const search = new URLSearchParams();
    if (params.status) search.set('status', String(params.status));
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    const qs = search.toString() ? `?${search.toString()}` : '';
    return requestJson(`/negotiations${qs}`, { method: 'GET' }, 'Failed to fetch negotiations');
  },

  getNegotiationById(id) {
    return requestJson(
      `/negotiations/${encodeURIComponent(id)}`,
      { method: 'GET' },
      'Failed to fetch negotiation details'
    );
  },

  postNegotiationMessage(id, text) {
    return requestJson(
      `/negotiations/${encodeURIComponent(id)}/message`,
      { method: 'POST', body: JSON.stringify({ text }) },
      'Failed to send negotiation message'
    );
  },

  submitNegotiationOffer(id, payload) {
    return requestJson(
      `/negotiations/${encodeURIComponent(id)}/offers`,
      { method: 'POST', body: JSON.stringify(payload || {}) },
      'Failed to submit offer'
    );
  },

  approveNegotiation(id) {
    return requestJson(
      `/negotiations/${encodeURIComponent(id)}/approve`,
      { method: 'POST', body: JSON.stringify({}) },
      'Failed to approve negotiation terms'
    );
  },

  rejectNegotiation(id, reason) {
    return requestJson(
      `/negotiations/${encodeURIComponent(id)}/reject`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      'Failed to reject negotiation'
    );
  },

  cancelNegotiation(id, reason) {
    return requestJson(
      `/negotiations/${encodeURIComponent(id)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      'Failed to cancel negotiation'
    );
  }
};
