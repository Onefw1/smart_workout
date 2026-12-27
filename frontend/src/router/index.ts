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
        title: '状态总览',
      },
    },
    {
      path: '/trainer',
      name: 'trainer',
      component: TrainerPage,
      meta: {
        title: '实时纠偏',
      },
    },
    {
      path: '/review',
      name: 'review',
      component: SessionReviewPage,
      meta: {
        title: '练后复盘',
      },
    },
    {
      path: '/analytics',
      name: 'analytics',
      component: AnalyticsPlanPage,
      meta: {
        title: '周期趋势',
      },
    },
    {
      path: '/plan',
      name: 'profile-plan',
      component: ProfilePlanPage,
      meta: {
        title: '画像与计划',
      },
    },
  ],
})
