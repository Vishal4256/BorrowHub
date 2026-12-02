import { API_BASE_URL } from '../config/apiConfig';

const API_BASE = API_BASE_URL;

const readApiError = async (res, fallback) => {
  const data = await res.json().catch(() => ({}));

  const error = new Error(data.error || fallback);

  if (data.code) error.code = data.code;
  if (data.retryAfter) error.retryAfter = data.retryAfter;

  return error;
};

const getAuthHeaders = () => {
  const token = localStorage.getItem('borrowhub_token');

  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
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
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Login failed');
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
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Registration failed');
    }
    return res.json();
  },

  async getMe() {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error('Failed to fetch user profile');
    return res.json();
  },

  async resendVerification() {
    const res = await fetch(`${API_BASE}/auth/resend-verification`, {
      method: 'POST',
      headers: getAuthHeaders()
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
    const res = await fetch(`${API_BASE}/location/search?${params.toString()}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Location search failed');
    }
    return res.json();
  },

  async reverseGeocode(lat, lng) {
    const params = new URLSearchParams({ lat: String(lat), lng: String(lng) });
    const res = await fetch(`${API_BASE}/location/reverse?${params.toString()}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Reverse geocoding failed');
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

    const res = await fetch(`${API_BASE}/equipment/nearby?${query.toString()}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to fetch nearby equipment listings');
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
    const res = await fetch(url);
    if (!res.ok) throw new Error('Failed to fetch equipment listings');
    return res.json();
  },

  async getEquipmentById(id) {
    const res = await fetch(`${API_BASE}/equipment/${id}`);
    if (!res.ok) throw new Error('Failed to fetch equipment details');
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
    return res.json();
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
    return res.json();
  },

  // Messages
  async getMessages(withUser, bookingId) {
    const query = new URLSearchParams();
    if (withUser) query.append('withUser', withUser);
    if (bookingId) query.append('bookingId', bookingId);
    const qs = query.toString();
    const res = await fetch(`${API_BASE}/messages${qs ? `?${qs}` : ''}`, {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error('Failed to fetch messages');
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDescription, budget })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to generate AI plan');
    }
    return res.json();
  },

  async suggestSmartPrice(payload) {
    const res = await fetch(`${API_BASE}/ai/smart-price`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to calculate smart price suggestion');
    }
    return res.json();
  },

  // Admin
  async getAdminOverview() {
    const res = await fetch(`${API_BASE}/admin/overview`, {
      headers: getAuthHeaders()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to load admin overview');
    return data;
  },

  async moderateUser(userId, trustTier) {
    const res = await fetch(`${API_BASE}/admin/users/${userId}/moderation`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ trustTier })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to update user tier');
    return data;
  },

  async moderateEquipmentAvailability(equipmentId, isAvailable) {
    const res = await fetch(`${API_BASE}/admin/equipment/${equipmentId}/availability`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isAvailable })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to update equipment visibility');
    return data;
  }
};
