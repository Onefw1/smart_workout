import { createRouter, createWebHistory } from 'vue-router'
import DashboardPage from '@/pages/DashboardPage.vue'
import TrainerPage from '@/pages/TrainerPage.vue'
import SessionReviewPage from '@/pages/SessionReviewPage.vue'
import AnalyticsPlanPage from '@/pages/AnalyticsPlanPage.vue'
import ProfilePlanPage from '@/pages/ProfilePlanPage.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'dashboard',
      component: DashboardPage,
      meta: {
        title: 'Dashboard 智能状态总览',
        shortLabel: 'Dashboard',
      },
    },
    {
      path: '/trainer',
      name: 'trainer',
      component: TrainerPage,
      meta: {
        title: 'AI Trainer 实时视觉纠偏',
        shortLabel: 'AI Trainer',
      },
    },
    {
      path: '/review',
      name: 'review',
      component: SessionReviewPage,
      meta: {
        title: 'Session Review 练后诊断复盘',
        shortLabel: 'Session Review',
      },
    },
    {
      path: '/analytics',
      name: 'analytics',
      component: AnalyticsPlanPage,
      meta: {
        title: 'Analytics & Plan 周期趋势与追溯',
        shortLabel: 'Analytics & Plan',
      },
    },
    {
      path: '/plan',
      name: 'profile-plan',
      component: ProfilePlanPage,
      meta: {
        title: 'Profile & Plan 画像与计划',
        shortLabel: 'Profile & Plan',
      },
    },
  ],
})
