import axios from 'axios'

export const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
})

// Auth token helpers
export const getToken = () => localStorage.getItem('lf_token')
export const setToken = (t: string) => localStorage.setItem('lf_token', t)
export const clearToken = () => localStorage.removeItem('lf_token')
export const isAuthenticated = () => !!getToken()

// Attach token to every request
api.interceptors.request.use((cfg) => {
  const token = getToken()
  if (token) cfg.headers.Authorization = `Bearer ${token}`
  return cfg
})

// Redirect to /login on 401
api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err?.response?.status === 401) {
      clearToken()
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

// Auth
export const login = (email: string, password: string) =>
  api.post('/auth/login', { email, password }).then((r) => r.data)
export const getMe = () => api.get('/auth/me').then((r) => r.data)

// AI Blueprint
export const analyzeSite = (url: string) =>
  api.post('/campaigns/analyze-site', { url }).then((r) => r.data)
export const suggestAudiences = (analysis: unknown, campaignType: string) =>
  api.post('/campaigns/suggest-audiences', { analysis, campaignType }).then((r) => r.data)
export const createFromSite = (payload: {
  url: string; campaignType?: string; selectedSegments?: unknown[]
  siteText?: string; analysis?: unknown; location?: string; tone?: string; offer?: string
}) => api.post('/campaigns/from-site', payload).then((r) => r.data)
export const approveBlueprint = (id: string, data: unknown) =>
  api.post(`/campaigns/${id}/approve-blueprint`, data).then((r) => r.data)

// Campaigns
export const getCampaigns = () => api.get('/campaigns').then((r) => r.data)
export const getCampaign = (id: string) => api.get(`/campaigns/${id}`).then((r) => r.data)
export const createCampaign = (data: unknown) => api.post('/campaigns', data).then((r) => r.data)
export const updateCampaign = (id: string, data: unknown) => api.patch(`/campaigns/${id}`, data).then((r) => r.data)
export const getCampaignLeads = (id: string, sample?: number) =>
  api.get(`/campaigns/${id}/leads`, { params: sample ? { sample } : {} }).then((r) => r.data)

// Emails
export const getBrand = () => api.get('/brand').then((r) => r.data)
export const saveBrand = (data: unknown) => api.put('/brand', data).then((r) => r.data)
export const previewEmail = (draft: unknown) => api.post('/email/preview', draft).then((r) => r.data)
export const testEmail = (draft: unknown) => api.post('/email/test', draft).then((r) => r.data)
export const saveSequence = (id: string, data: { subject: string; body: string }) => api.patch(`/sequences/${id}`, data).then((r) => r.data)

// Leads
export const getCampaignTypes = () => api.get('/campaign-types').then((r) => r.data)
export const createEmptyCampaign = (data: unknown) => api.post('/campaigns/empty', data).then((r) => r.data)
export const importLeads = (campaignId: string, leads: unknown[]) => api.post('/leads/import', { campaignId, leads }).then((r) => r.data)
export const getAllLeads = () => api.get('/leads').then((r) => r.data)
export const bulkLeads = (ids: string[], action: string) => api.post('/leads/bulk', { ids, action }).then((r) => r.data)
export const scoreLeads = (campaignId: string) => api.post(`/campaigns/${campaignId}/score-leads`).then((r) => r.data)
export const getStats = () => api.get('/stats').then((r) => r.data)
export const findSocials = (campaignId: string) => api.post(`/campaigns/${campaignId}/find-socials`).then((r) => r.data)
export const draftDm = (leadId: string) => api.post(`/leads/${leadId}/dm-draft`).then((r) => r.data)
export const getLead = (id: string) => api.get(`/leads/${id}`).then((r) => r.data)
export const updateLead = (id: string, data: unknown) => api.patch(`/leads/${id}`, data).then((r) => r.data)
export const convertLead = (leadId: string, data: unknown) =>
  api.post(`/leads/${leadId}/convert`, data).then((r) => r.data)

// Inboxes
export const getInboxes = () => api.get('/inboxes').then((r) => r.data)
export const createInbox = (data: unknown) => api.post('/inboxes', data).then((r) => r.data)
export const updateInbox = (id: string, data: unknown) => api.patch(`/inboxes/${id}`, data).then((r) => r.data)
export const deleteInbox = (id: string) => api.delete(`/inboxes/${id}`)
export const resetDailyCounters = () => api.post('/inboxes/reset-daily').then((r) => r.data)

// Replies
export const getReplies = (status?: string) =>
  api.get('/replies', { params: status ? { status } : {} }).then((r) => r.data)
export const getReply = (id: string) => api.get(`/replies/${id}`).then((r) => r.data)
export const sendReply = (id: string, editedReply?: string, style?: string) =>
  api.post(`/replies/${id}/send`, { editedReply, style }).then((r) => r.data)
export const dismissReply = (id: string) => api.post(`/replies/${id}/dismiss`).then((r) => r.data)
export const updateReply = (id: string, aiDraftReply: string) =>
  api.patch(`/replies/${id}`, { aiDraftReply }).then((r) => r.data)
