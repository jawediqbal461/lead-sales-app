import axios from 'axios'

export const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
})

// Campaigns
export const getCampaigns = () => api.get('/campaigns').then((r) => r.data)
export const getCampaign = (id: string) => api.get(`/campaigns/${id}`).then((r) => r.data)
export const createCampaign = (data: unknown) => api.post('/campaigns', data).then((r) => r.data)
export const updateCampaign = (id: string, data: unknown) => api.patch(`/campaigns/${id}`, data).then((r) => r.data)
export const getCampaignLeads = (id: string, sample?: number) =>
  api.get(`/campaigns/${id}/leads`, { params: sample ? { sample } : {} }).then((r) => r.data)
export const approveLeads = (id: string, data: unknown) =>
  api.post(`/campaigns/${id}/approve-leads`, data).then((r) => r.data)
export const launchCampaign = (id: string) => api.post(`/campaigns/${id}/launch`).then((r) => r.data)

// Leads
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
export const sendReply = (id: string, editedReply?: string) =>
  api.post(`/replies/${id}/send`, editedReply ? { editedReply } : {}).then((r) => r.data)
export const dismissReply = (id: string) => api.post(`/replies/${id}/dismiss`).then((r) => r.data)
export const updateReply = (id: string, aiDraftReply: string) =>
  api.patch(`/replies/${id}`, { aiDraftReply }).then((r) => r.data)
