import React, { useEffect, useState } from 'react';
import { Gift } from 'lucide-react';
import { 
  Course, 
  Order, 
  CMSSectionsConfig,
  HeroBannerItem,
  Article,
  Instructor
} from './types';
import { 
  COURSES, 
  HERO_BANNERS,
  INITIAL_ARTICLES
} from './data/courseraData';
import { DEFAULT_CMS_SECTIONS } from './data/coursesData';
import { api, isBackendEnabled, Paginated } from './lib/api';
import { canBuy, Intake, recruitingClasses } from './lib/selling';
import { parseRoute, routePath, View } from './lib/routes';
import { applyPageMeta } from './lib/siteSeo';
import { trackView } from './lib/attribution';
import { getCachedBanners, subscribeBannersUpdate, broadcastBannersUpdate } from './lib/bannerSync';

// Coursera Components
import { CourseraHeader } from './components/CourseraHeader';
import { CourseraHeroBanners } from './components/CourseraHeroBanners';
import { CourseraPartnersBar } from './components/CourseraPartnersBar';
import { CourseraShelf } from './components/CourseraShelf';
import { CourseraPlusBanner } from './components/CourseraPlusBanner';
import { CourseraTestimonials } from './components/CourseraTestimonials';
import { CourseraFAQ } from './components/CourseraFAQ';
import { CourseraFooter } from './components/CourseraFooter';
import { IntroSection } from './components/IntroSection';
import { AboutSection } from './components/AboutSection';

// Subpages & Modals
import { CourseraCatalogPage } from './components/CourseraCatalogPage';
import { CourseraCourseDetailPage } from './components/CourseraCourseDetailPage';
import { CourseraArticlesPage } from './components/CourseraArticlesPage';
import { CourseraArticleDetailPage } from './components/CourseraArticleDetailPage';
import { CourseraAboutPage } from './components/CourseraAboutPage';
import { CourseraCheckoutModal, CheckoutPrefill } from './components/CourseraCheckoutModal';
import { RegistrationModal } from './components/RegistrationModal';
import { YouTubeTrialModal } from './components/YouTubeTrialModal';
import { FloatingContact } from './components/FloatingContact';
import { MobileBottomNav } from './components/MobileBottomNav';
import { TopLoadingBar, startPageLoading, donePageLoading } from './components/TopLoadingBar';
import { PageLoader } from './components/PageLoader';
import { ReferralModal } from './components/ReferralModal';

const LIVE = isBackendEnabled();
// Sections missing from the server config get their texts from the defaults, but never sample people,
// partners or photos.
const LIVE_SECTIONS: CMSSectionsConfig = {
  ...DEFAULT_CMS_SECTIONS,
  partners: { ...DEFAULT_CMS_SECTIONS.partners, items: [] },
  instructors: { ...DEFAULT_CMS_SECTIONS.instructors, items: [] },
  gallery: { ...DEFAULT_CMS_SECTIONS.gallery, photos: [] },
};

export default function App() {
  // Every page has its own URL (/khoa-hoc/<slug>, /tin-tuc/<slug>, /ve-chung-toi...): see lib/routes.ts.
  // The staff app (/app) and program / account pages are separate bundles (main.tsx).
  const initialRoute = parseRoute(window.location.pathname) ?? { view: 'home' as View };
  const [currentView, setCurrentView] = useState<View>(initialRoute.view);
  // Slug from the URL waiting for the course / article list (deep link or back/forward).
  const [pendingSlug, setPendingSlug] = useState<string | undefined>(initialRoute.slug);
  // Signed preview link from /app (?preview=...): shows a course that is not on sale yet.
  const [previewToken] = useState(() => new URLSearchParams(window.location.search).get('preview') || '');
  const [previewing, setPreviewing] = useState(false);
  // The live course / article lists have arrived (or there is no backend: bundled data only).
  const [contentLoaded, setContentLoaded] = useState(!isBackendEnabled());
  const [articleMissing, setArticleMissing] = useState<string | undefined>();

  // Core Data
  // Live site: only what the API returns, never the bundled samples (they are for demo mode only).
  const [courses, setCourses] = useState<Course[]>(LIVE ? [] : COURSES);
  const [orders, setOrders] = useState<Order[]>([]);
  const [articles, setArticles] = useState<Article[]>(LIVE ? [] : INITIAL_ARTICLES);
  const [instructors, setInstructors] = useState<Instructor[]>(LIVE ? [] : DEFAULT_CMS_SECTIONS.instructors.items);
  const [cmsSections, setCmsSections] = useState<CMSSectionsConfig>(LIVE ? LIVE_SECTIONS : DEFAULT_CMS_SECTIONS);
  const [banners, setBanners] = useState<HeroBannerItem[]>(() => {
    const cached = getCachedBanners();
    if (cached && cached.length > 0) return cached;
    return LIVE ? [] : HERO_BANNERS;
  });

  // Real-time synchronization subscription for banners (cross-tab and within session)
  useEffect(() => {
    const unsubscribe = subscribeBannersUpdate((updated) => {
      if (Array.isArray(updated) && updated.length > 0) {
        setBanners(updated);
      }
    });
    return unsubscribe;
  }, []);

  // Active Selected Course & Article
  const [selectedCourse, setSelectedCourse] = useState<Course>(COURSES[0]);
  const [selectedArticle, setSelectedArticle] = useState<Article>(INITIAL_ARTICLES[0]);

  // Search State
  // One search for the header and the catalogue, kept in the address (?q=) so it can be shared.
  const [searchQuery, setSearchQuery] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [searchCategory, setSearchCategory] = useState('Tất cả');

  // Modals State
  const [checkoutCourse, setCheckoutCourse] = useState<Course | null>(null);
  const [checkoutPrefill, setCheckoutPrefill] = useState<CheckoutPrefill | undefined>(undefined);
  const [registrationCourse, setRegistrationCourse] = useState<Course | null>(null);
  const [showRegistrationModal, setShowRegistrationModal] = useState(false);
  const [showReferralModal, setShowReferralModal] = useState(false);
  const [trialVideo, setTrialVideo] = useState<{ videoId: string; title: string; course?: Course } | null>(null);

  // Enrolled courses state
  const [enrolledCourseIds, setEnrolledCourseIds] = useState<string[]>([
    'google-data-analytics',
    'deeplearning-machine-learning'
  ]);

  // Live content from the Django API (an empty list stays empty: no fallback to the demo samples).
  useEffect(() => {
    if (!isBackendEnabled()) return;
    let cancelled = false;
    const load = async () => {
      const bannerTimestamp = Date.now();
      const [courseRes, articleRes, bannerRes, sectionsRes, instructorRes] = await Promise.allSettled([
        api.get<Course[]>('/public/courses/'),
        api.get<Paginated<Article>>('/public/articles/'),
        api.get<HeroBannerItem[]>(`/public/banners/?_t=${bannerTimestamp}`),
        api.get<{ data: CMSSectionsConfig }>('/public/site-config/homepage_sections/'),
        api.get<Instructor[]>('/public/instructors/')
      ]);
      if (cancelled) return;
      if (courseRes.status === 'fulfilled') {
        setCourses(courseRes.value);
        if (courseRes.value.length) setSelectedCourse(courseRes.value[0]);
      }
      if (articleRes.status === 'fulfilled') {
        setArticles(articleRes.value.results);
        if (articleRes.value.results.length) setSelectedArticle(articleRes.value.results[0]);
      }
      if (bannerRes.status === 'fulfilled' && Array.isArray(bannerRes.value) && bannerRes.value.length > 0) {
        setBanners(bannerRes.value);
        broadcastBannersUpdate(bannerRes.value);
      }
      if (sectionsRes.status === 'fulfilled' && sectionsRes.value.data?.hero) {
        const raw = sectionsRes.value.data;
        setCmsSections({
          ...LIVE_SECTIONS,
          ...raw,
          partners: {
            ...LIVE_SECTIONS.partners,
            ...raw.partners,
            items: Array.isArray(raw.partners?.items) ? raw.partners.items : [],
          },
          instructors: {
            ...LIVE_SECTIONS.instructors,
            ...raw.instructors,
            items: Array.isArray(raw.instructors?.items) ? raw.instructors.items : [],
          },
          gallery: {
            ...LIVE_SECTIONS.gallery,
            ...raw.gallery,
            photos: Array.isArray(raw.gallery?.photos) ? raw.gallery.photos : [],
          },
        });
      }
      if (instructorRes.status === 'fulfilled') {
        setInstructors(instructorRes.value);
      }
      setContentLoaded(true);
    };
    load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Shelves
  const trendingAICourses = courses.filter((c) => c.category === 'Trí tuệ nhân tạo (AI)' || c.badgeSection === 'trending_ai');
  const professionalCertificates = courses.filter((c) => c.type === 'Chứng chỉ Chuyên môn');
  const degreePrograms = courses.filter((c) => c.type === 'Bằng cấp Trực tuyến' || c.badgeSection === 'hot_new');
  // "Nổi bật": the courses staff put there, and every course on sale no other shelf shows (a new course
  // is on the homepage as soon as it is on sale, whatever staff filled in).
  const mostPopularCourses = courses.filter(
    (c) =>
      c.badgeSection === 'most_popular' ||
      !(trendingAICourses.includes(c) || professionalCertificates.includes(c) || degreePrograms.includes(c))
  );
  // A shelf shows when it has courses that an earlier shelf did not already show as a whole.
  const visibleShelves: Record<string, number> = {};
  {
    const seen = new Set<string>();
    (
      [
        ['popular-shelf', mostPopularCourses, cmsSections.bestsellers?.enabled !== false],
        ['ai-shelf', trendingAICourses, (cmsSections.recommended?.enabled ?? cmsSections.trendingAI?.enabled) !== false],
        ['certificates-shelf', professionalCertificates, (cmsSections.newReleases?.enabled ?? cmsSections.certificates?.enabled) !== false],
        ['degrees-shelf', degreePrograms, (cmsSections.mostUseful?.enabled ?? cmsSections.degrees?.enabled) !== false]
      ] as [string, Course[], boolean][]
    ).forEach(([id, list, enabled]) => {
      const key = list.map((c) => c.id).sort().join(',');
      if (enabled && list.length && !seen.has(key)) {
        seen.add(key);
        visibleShelves[id] = list.length;
      }
    });
  }

  // ---- Routing: state <-> URL ----
  const go = (view: View, slug?: string, search = '') => {
    startPageLoading();
    const query = view === 'catalog' && searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : search;
    const path = routePath(view, slug) + query;
    if (path !== window.location.pathname + window.location.search) window.history.pushState(null, '', path);
    setCurrentView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => donePageLoading(), 150);
  };

  // /tuyen-sinh (the old campaigns list) is the catalogue on its recruiting courses; the search follows the address.
  const [catalogRecruiting, setCatalogRecruiting] = useState(() => /^\/tuyen-sinh\/?$/.test(window.location.pathname));
  useEffect(() => {
    if (/^\/tuyen-sinh\/?$/.test(window.location.pathname)) window.history.replaceState(null, '', '/khoa-hoc');
  }, []);
  useEffect(() => {
    if (currentView !== 'catalog') return;
    const q = searchQuery.trim();
    const url = `/khoa-hoc${q ? `?q=${encodeURIComponent(q)}` : ''}`;
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(null, '', url);
  }, [currentView, searchQuery]);

  // Browser back / forward.
  useEffect(() => {
    const onPopState = () => {
      startPageLoading();
      const route = parseRoute(window.location.pathname) ?? { view: 'home' as View };
      setCurrentView(route.view);
      setPendingSlug(route.slug);
      setTimeout(() => donePageLoading(), 150);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Resolve a slug from the URL once the lists are there (an article beyond the first page is fetched).
  useEffect(() => {
    // Wait for the live lists: the bundled demo data must not answer a deep link.
    if (!pendingSlug || !contentLoaded) return;
    if (currentView === 'course-detail' && previewToken && isBackendEnabled()) {
      api
        .get<Course>(`/public/courses/${encodeURIComponent(pendingSlug)}/?preview=${encodeURIComponent(previewToken)}`)
        .then((c) => {
          setSelectedCourse(c);
          setPreviewing(true);
          setPendingSlug(undefined);
        })
        .catch(() => setContentLoaded(true));
      return;
    }
    if (currentView === 'course-detail') {
      const found = courses.find((c) => c.slug === pendingSlug);
      if (found) {
        setSelectedCourse(found);
        setPendingSlug(undefined);
      }
    } else if (currentView === 'article-detail') {
      const found = articles.find((a) => a.slug === pendingSlug);
      if (found) {
        setSelectedArticle(found);
        setPendingSlug(undefined);
      } else if (isBackendEnabled()) {
        api
          .get<Article>(`/public/articles/${encodeURIComponent(pendingSlug)}/`)
          .then((a) => {
            setSelectedArticle(a);
            setPendingSlug(undefined);
          })
          .catch(() => setArticleMissing(pendingSlug));
      }
    }
  }, [pendingSlug, currentView, courses, articles, contentLoaded]);

  /** Deep link still resolving, or pointing to nothing. */
  const pendingPage = (kind: 'course' | 'article') => {
    const missing = kind === 'course' ? contentLoaded : articleMissing === pendingSlug;
    return (
      <main className="flex-1 max-w-3xl mx-auto px-4 py-20 text-center text-slate-600 space-y-3">
        {missing ? (
          <>
            <h1 className="text-xl font-bold text-slate-900">Không tìm thấy {kind === 'course' ? 'khóa học' : 'bài viết'}</h1>
            <p className="text-sm">Trang có thể đã được đổi tên hoặc gỡ xuống.</p>
            <button type="button" onClick={() => go(kind === 'course' ? 'catalog' : 'articles')}
              className="px-4 py-2 rounded-xl bg-[#0073C1] text-white text-sm font-bold cursor-pointer">
              {kind === 'course' ? 'Xem các khóa học' : 'Xem tin tức & cẩm nang'}
            </button>
          </>
        ) : (
          <p className="text-sm">Đang tải…</p>
        )}
      </main>
    );
  };

  // Title, description, canonical and share tags of the page (same data the server gives bots).
  useEffect(() => {
    let fallback = 'TWings Academy – Đào tạo & Tuyển sinh Nhân sự Ngân hàng';
    if (currentView === 'articles') {
      fallback = 'Tin tức & Cẩm nang nghề nghiệp | TWings Academy';
    } else if (currentView === 'article-detail' && selectedArticle) {
      fallback = `${selectedArticle.metaTitle || selectedArticle.title} | TWings Academy`;
    } else if (currentView === 'catalog') {
      fallback = 'Khóa học & Chương trình đào tạo | TWings Academy';
    } else if (currentView === 'course-detail' && selectedCourse) {
      fallback = `${selectedCourse.title} | TWings Academy`;
    } else if (currentView === 'about') {
      fallback = 'Về chúng tôi | TWings Academy';
    }

    applyPageMeta(window.location.pathname, fallback);
    trackView(window.location.pathname);
  }, [currentView, selectedCourse, selectedArticle]);

  const handleNavigate = (view: View) => {
    setCatalogRecruiting(false);
    go(view);
  };

  /** The course page; a class card opens it on that class (?lop=<class>: the class's link). */
  const handleSelectCourse = (course: Course, intake?: Intake) => {
    setSelectedCourse(course);
    setPendingSlug(undefined);
    go('course-detail', course.slug, intake?.slug ? `?lop=${encodeURIComponent(intake.slug)}` : '');
  };

  // A class's old link (/tuyen-sinh/<class>): its course page with the class chosen; a class no longer
  // on the site: the classes recruiting now.
  useEffect(() => {
    if (currentView !== 'class-link' || !pendingSlug) return;
    const slug = pendingSlug;
    const toCatalog = () => {
      window.history.replaceState(null, '', '/khoa-hoc');
      setPendingSlug(undefined);
      setCatalogRecruiting(true);
      setCurrentView('catalog');
    };
    if (!isBackendEnabled()) return toCatalog();
    api
      .get<{ slug: string; courseSlug: string }>(`/public/classes/${encodeURIComponent(slug)}/`)
      .then((c) => {
        window.history.replaceState(null, '', `/khoa-hoc/${encodeURIComponent(c.courseSlug)}?lop=${encodeURIComponent(c.slug)}`);
        setPendingSlug(c.courseSlug);
        setCurrentView('course-detail');
      })
      .catch(toCatalog);
  }, [currentView, pendingSlug]);

  const handleSelectArticle = (article: Article) => {
    setSelectedArticle(article);
    setPendingSlug(undefined);
    go('article-detail', article.slug);
  };


  /** "Đăng ký học": straight to payment when the course is on sale, else the consultation form. */
  const handleBuy = (course: Course, intakeName?: string) => {
    if (LIVE && canBuy(course)) {
      setCheckoutPrefill(intakeName ? { intakeName } : undefined);
      setCheckoutCourse(course);
    } else handleOpenRegistration(course);
  };

  const handleOpenRegistration = (course?: Course) => {
    setRegistrationCourse(course || selectedCourse || courses[0]);
    setShowRegistrationModal(true);
  };

  const handleOpenYouTubeTrial = (videoId: string, title: string, course?: Course) => {
    setTrialVideo({ videoId, title, course });
  };

  const handlePaymentSuccess = (newOrder: Order) => {
    setOrders([newOrder, ...orders]);
    if (!enrolledCourseIds.includes(newOrder.courseId)) {
      setEnrolledCourseIds([...enrolledCourseIds, newOrder.courseId]);
    }
  };

  const handleRegistrationSuccess = (newOrder: Order) => {
    setOrders([newOrder, ...orders]);
  };

  if (!contentLoaded) {
    return <PageLoader message="Đang tải dữ liệu TWings Academy..." />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-white font-sans text-slate-800">
      <TopLoadingBar />
      {/* 1. Global Coursera Top Header */}
      <CourseraHeader
        currentView={currentView}
        onNavigate={handleNavigate}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={() => handleNavigate('catalog')}
        onOpenConsultation={() => handleOpenRegistration()}
        courses={courses}
        onOpenCourse={handleSelectCourse}
        onOpenReferral={() => setShowReferralModal(true)}
      />

      {/* 2. Subpage: Course Catalog */}
      {currentView === 'catalog' && (
        <CourseraCatalogPage
          courses={courses}
          enrolledCourseIds={enrolledCourseIds}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          initialCategory={searchCategory}
          initialRecruitingOnly={catalogRecruiting}
          onOpenConsultation={() => handleOpenRegistration()}
          onSelectCourse={handleSelectCourse}
          onEnrollCourse={handleBuy}
        />
      )}

      {/* 3. Subpage: Course Detail Landing Page */}
      {currentView === 'course-detail' && pendingSlug && pendingPage('course')}
      {currentView === 'course-detail' && !pendingSlug && previewing && (
        <div className="bg-amber-400 text-amber-950 text-center text-xs font-bold py-2 px-4">
          Bản xem trước – khóa học chưa được mở bán, trang này không hiển thị công khai.
        </div>
      )}
      {currentView === 'course-detail' && !pendingSlug && (
        <CourseraCourseDetailPage
          course={selectedCourse}
          isEnrolled={enrolledCourseIds.includes(selectedCourse.id)}
          onBack={() => handleNavigate('catalog')}
          onEnrollCourse={handleBuy}
          onCheckout={(c, prefill) => {
            setCheckoutPrefill(prefill);
            setCheckoutCourse(c);
          }}
          onQuickRegisterSuccess={handleRegistrationSuccess}
          onStartLesson={(c, l) => {
            const vidId = l.youtubeId || c.youtubeVideoId;
            if (vidId) handleOpenYouTubeTrial(vidId, `${c.title} - ${l.title}`, c);
            else handleOpenRegistration(c);
          }}
          onNavigateClassroom={() => {
            window.location.href = '/learn/';
          }}
        />
      )}

      {/* 4. Subpage: Articles & News SEO */}
      {currentView === 'articles' && (
        <CourseraArticlesPage
          articles={articles}
          courses={courses}
          onSelectArticle={handleSelectArticle}
          onSelectCourse={handleSelectCourse}
          onOpenConsultation={() => handleOpenRegistration()}
        />
      )}

      {/* 4b. Subpage: Standalone Article Detail Page (User: "Mỗi bài viết chi tiết lại là 1 trang con chứ không phải dạng popup. Trong chi tiết bài viết cần gợi ý học các khóa học phù hợp") */}
      {currentView === 'article-detail' && pendingSlug && pendingPage('article')}
      {currentView === 'article-detail' && !pendingSlug && selectedArticle && (
        <CourseraArticleDetailPage
          article={selectedArticle}
          allCourses={courses}
          onBackToArticles={() => handleNavigate('articles')}
          onSelectCourse={handleSelectCourse}
          onOpenConsultation={() => handleOpenRegistration()}
        />
      )}

      {/* 4c. Subpage: Standalone About Us Page (Về Chúng Tôi) */}
      {currentView === 'about' && (
        <CourseraAboutPage
          aboutData={cmsSections.about}
          instructors={instructors}
          instructorsTitle={cmsSections.instructors?.title}
          photos={cmsSections.gallery?.photos || []}
          galleryTitle={cmsSections.gallery?.title}
          partners={cmsSections.partners?.items || []}
          partnersTitle={cmsSections.partners?.title}
          onNavigate={handleNavigate}
          onOpenConsultation={() => handleOpenRegistration()}
        />
      )}

      {/* A class's old link, on its way to the course page */}
      {currentView === 'class-link' && (
        <main className="flex-1 max-w-3xl mx-auto px-4 py-20 text-center text-slate-500 text-sm">Đang tải…</main>
      )}

      {/* 5. Subpage: Coursera Official Homepage */}
      {currentView === 'home' && (
        <main className="flex-1">
          {/* The page's main heading for search engines and screen readers (the banners carry the visuals). */}
          <h1 className="sr-only">
            {cmsSections.about?.title || 'TWings Academy'} – Đào tạo thực chiến nghiệp vụ ngân hàng, tài chính và tuyển sinh nhân sự
          </h1>
          {/* Horizontal Scrolling Hero Banners (User: "có thể có nhiều hơn 2 và cần chạy cuộn ngang") */}
          {cmsSections.hero.enabled && (
            <CourseraHeroBanners
              banners={banners}
              onExploreAI={() => {
                setSearchCategory('Trí tuệ nhân tạo (AI)');
                handleNavigate('catalog');
              }}
              onBrowseCatalog={() => handleNavigate('catalog')}
              onOpenConsultation={(bannerTitle) => handleOpenRegistration()}
              onOpenYouTubeTrial={(videoId, title) => handleOpenYouTubeTrial(videoId, title)}
              onScrollToShelf={(shelfId) => {
                const el = document.getElementById(shelfId);
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
            />
          )}

          {/* Classes recruiting now (nothing shown when none is): the same card as the courses, opening
              the course page on the class */}
          <CourseraShelf
            id="tuyen-sinh"
            badgeTag={cmsSections.recruiting?.badge || 'Lớp sắp khai giảng'}
            title={cmsSections.recruiting?.title || 'Đang tuyển sinh'}
            subtitle={cmsSections.recruiting?.subtitle || 'Các lớp đang nhận đăng ký: ngày khai giảng, hạn đăng ký và số chỗ còn lại.'}
            classes={recruitingClasses(courses)}
            enrolledCourseIds={enrolledCourseIds}
            onSelectCourse={handleSelectCourse}
            onEnrollCourse={handleBuy}
            onOpenYouTubeTrial={(c) => (c.youtubeVideoId ? handleOpenYouTubeTrial(c.youtubeVideoId, c.title, c) : handleOpenRegistration(c))}
            onViewAll={() => {
              handleNavigate('catalog');
              setCatalogRecruiting(true);
            }}
          />

          {/* Institutional Partners Bar (Managed in CMS) */}
          {cmsSections.partners.enabled && (
            <CourseraPartnersBar 
              partners={cmsSections.partners.items} 
              title={cmsSections.partners.title}
            />
          )}

          {/* Intro Section: PDF Trang 2 - Nâng tầm năng lực, kiến tạo tương lai */}
          {cmsSections.intro?.enabled !== false && (
            <IntroSection 
              introData={cmsSections.intro}
              shelfCounts={visibleShelves}
              onScrollToSection={(id) => {
                const el = document.getElementById(id);
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
            />
          )}

          {/* Shelf 1: Most Popular Courses */}
          {!!visibleShelves['popular-shelf'] && (
            <CourseraShelf
              id="popular-shelf"
              badgeTag={cmsSections.bestsellers?.badge || 'Khóa học & Chứng chỉ hàng đầu'}
              title={cmsSections.bestsellers?.title || 'Các khóa học và Chứng chỉ phổ biến nhất'}
              subtitle={cmsSections.bestsellers?.subtitle || 'Khóa học thực chiến nổi bật của TWings Academy, có lịch khai giảng và hỗ trợ trả góp.'}
              courses={mostPopularCourses}
              enrolledCourseIds={enrolledCourseIds}
              onSelectCourse={handleSelectCourse}
              onEnrollCourse={handleBuy}
              onOpenYouTubeTrial={(c) => (c.youtubeVideoId ? handleOpenYouTubeTrial(c.youtubeVideoId, c.title, c) : handleOpenRegistration(c))}
              onViewAll={() => handleNavigate('catalog')}
            />
          )}

          {/* Shelf 2: Trending AI & Generative AI */}
          {!!visibleShelves['ai-shelf'] && (
            <CourseraShelf
              id="ai-shelf"
              badgeTag={cmsSections.recommended?.badge || 'Đột phá công nghệ 2026'}
              title={cmsSections.recommended?.title || cmsSections.trendingAI?.title || 'Khám phá các khóa học AI & Công nghệ đột phá'}
              subtitle={cmsSections.recommended?.subtitle || cmsSections.trendingAI?.subtitle || 'Ứng dụng AI và công nghệ vào công việc tài chính – ngân hàng.'}
              courses={trendingAICourses}
              enrolledCourseIds={enrolledCourseIds}
              onSelectCourse={handleSelectCourse}
              onEnrollCourse={handleBuy}
              onOpenYouTubeTrial={(c) => (c.youtubeVideoId ? handleOpenYouTubeTrial(c.youtubeVideoId, c.title, c) : handleOpenRegistration(c))}
              onViewAll={() => {
                setSearchCategory('Trí tuệ nhân tạo (AI)');
                handleNavigate('catalog');
              }}
            />
          )}

          {/* Shelf 3: Professional Certificates */}
          {!!visibleShelves['certificates-shelf'] && (
            <CourseraShelf
              id="certificates-shelf"
              badgeTag={cmsSections.newReleases?.badge || 'Khởi đầu sự nghiệp mới'}
              title={cmsSections.newReleases?.title || cmsSections.certificates?.title || 'Chứng chỉ chuyên môn'}
              subtitle={cmsSections.newReleases?.subtitle || cmsSections.certificates?.subtitle || 'Trang bị các kỹ năng nghề nghiệp thực tế có chứng chỉ được doanh nghiệp săn đón.'}
              courses={professionalCertificates}
              enrolledCourseIds={enrolledCourseIds}
              onSelectCourse={handleSelectCourse}
              onEnrollCourse={handleBuy}
              onOpenYouTubeTrial={(c) => (c.youtubeVideoId ? handleOpenYouTubeTrial(c.youtubeVideoId, c.title, c) : handleOpenRegistration(c))}
              onViewAll={() => handleNavigate('catalog')}
            />
          )}

          {/* TWings Plus subscription banner: only when staff switch it on (no such plan is sold yet) */}
          {cmsSections.courseraPlus?.enabled === true && (
            <CourseraPlusBanner 
              config={cmsSections.courseraPlus}
              onJoinPlus={() => handleNavigate('catalog')} 
            />
          )}

          {/* Shelf 4: Degrees & Online Master's */}
          {!!visibleShelves['degrees-shelf'] && (
            <CourseraShelf
              id="degrees-shelf"
              badgeTag={cmsSections.mostUseful?.badge || 'Bằng cấp trực tuyến 100%'}
              title={cmsSections.mostUseful?.title || cmsSections.degrees?.title || 'Chương trình Cử nhân & Thạc sĩ từ các trường đại học uy tín'}
              subtitle={cmsSections.mostUseful?.subtitle || cmsSections.degrees?.subtitle || 'Chương trình học dài hạn cùng các trường đối tác.'}
              courses={degreePrograms}
              enrolledCourseIds={enrolledCourseIds}
              onSelectCourse={handleSelectCourse}
              onEnrollCourse={handleBuy}
              onOpenYouTubeTrial={(c) => (c.youtubeVideoId ? handleOpenYouTubeTrial(c.youtubeVideoId, c.title, c) : handleOpenRegistration(c))}
              onViewAll={() => handleNavigate('catalog')}
            />
          )}

          {/* About TWings Academy: Brand Pitch & Highlights */}
          {cmsSections.about?.enabled !== false && (
            <AboutSection 
              aboutData={cmsSections.about} 
              onNavigateToAbout={() => handleNavigate('about')}
              onOpenConsultation={() => handleOpenRegistration()}
            />
          )}

          {/* Learner Outcomes & Testimonials */}
          {cmsSections.testimonials?.enabled !== false && (
            <CourseraTestimonials config={cmsSections.testimonials} />
          )}

          {/* Frequently Asked Questions */}
          {cmsSections.faq?.enabled !== false && (
            <CourseraFAQ config={cmsSections.faq} />
          )}
        </main>
      )}

      {/* Global Footer */}
      <CourseraFooter onNavigate={handleNavigate} courses={courses} onSelectCourse={handleSelectCourse} />
      <button
        type="button"
        onClick={() => setShowReferralModal(true)}
        className="fixed bottom-[5.25rem] md:bottom-6 left-3 md:left-auto md:right-6 z-40 flex items-center gap-2 rounded-full bg-gradient-to-r from-[#263060] to-[#0073C1] px-4 py-3 text-xs font-black text-white shadow-xl shadow-[#0073C1]/25 transition hover:scale-105 print:hidden"
        title="Giới thiệu học viên"
      >
        <Gift className="h-4 w-4" />
        <span>Giới thiệu học viên</span>
      </button>
      <FloatingContact raised={currentView === 'course-detail'} />
      {/* The course page has its own buy bar at the bottom on phones. */}
      {currentView !== 'course-detail' && <MobileBottomNav
        currentView={currentView}
        onNavigate={handleNavigate}
        onOpenConsultation={() => handleOpenRegistration()}
        onOpenReferral={() => setShowReferralModal(true)}
      />}
      {showReferralModal && <ReferralModal onClose={() => setShowReferralModal(false)} />}

      {/* Comprehensive Personal Info Registration Modal */}
      {showRegistrationModal && (
        <RegistrationModal
          course={registrationCourse}
          allCourses={courses}
          onClose={() => setShowRegistrationModal(false)}
          onSubmitSuccess={(order) => {
            handleRegistrationSuccess(order);
          }}
          onOpenVietQR={(c, prefill) => {
            setShowRegistrationModal(false);
            setCheckoutPrefill(prefill);
            setCheckoutCourse(c);
          }}
        />
      )}

      {/* YouTube Embedded Video Trial Modal (User: "cho học thử bằng cách tôi upload video lên youtube và nhúng vào") */}
      {trialVideo && (
        <YouTubeTrialModal
          course={trialVideo.course}
          customVideoId={trialVideo.videoId}
          customTitle={trialVideo.title}
          onClose={() => setTrialVideo(null)}
          onOpenRegister={(c) => {
            setTrialVideo(null);
            handleOpenRegistration(c || trialVideo.course);
          }}
        />
      )}

      {/* VietQR Checkout Modal */}
      {checkoutCourse && (
        <CourseraCheckoutModal
          course={checkoutCourse}
          prefill={checkoutPrefill}
          onClose={() => {
            setCheckoutCourse(null);
            setCheckoutPrefill(undefined);
          }}
          onPaymentSuccess={handlePaymentSuccess}
        />
      )}
    </div>
  );
}
