/* ==========================================================================
   MEDICODE DASHBOARD INTERACTIVE SCRIPT (dashboard.js)
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {

    // --------------------------------------------------
    // 1. Session & User Data Initialization
    // --------------------------------------------------
    const userDisplayName = document.getElementById('user-display-name');
    const sidebarUserName = document.getElementById('sidebar-user-name');
    const welcomeName = document.getElementById('welcome-name');
    const userAvatarText = document.getElementById('user-avatar-text');
    const avatarLargeText = document.getElementById('avatar-large-text');

    const storedUser = sessionStorage.getItem('medicodeUser') || sessionStorage.getItem('medicodeToken');
    let userName = 'Bonda Charan';
    let userInitials = 'BC';

    if (storedUser) {
        try {
            const parsed = JSON.parse(storedUser);
            if (parsed && parsed.name) userName = parsed.name;
        } catch {
            if (storedUser !== 'demo-login') userName = storedUser;
        }
    }

    // Compute initials from user name
    const nameParts = userName.split(' ');
    if (nameParts.length >= 2) {
        userInitials = (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase();
    } else if (nameParts.length === 1 && nameParts[0].length > 0) {
        userInitials = nameParts[0].substring(0, 2).toUpperCase();
    }

    if (userDisplayName) userDisplayName.textContent = userName;
    if (sidebarUserName) sidebarUserName.textContent = userName;
    if (welcomeName) welcomeName.textContent = userName;
    if (userAvatarText) userAvatarText.textContent = userInitials;
    if (avatarLargeText) avatarLargeText.textContent = userInitials;

    // --------------------------------------------------
    // 2. Tab Switcher Logic
    // --------------------------------------------------
    const navItems = document.querySelectorAll('.sidebar-nav .nav-item');
    const tabPanes = document.querySelectorAll('.tab-pane');

    const switchTab = (targetTabId) => {
        navItems.forEach(item => {
            if (item.getAttribute('data-tab') === targetTabId) {
                item.classList.add('active');
            } else {
                item.classList.remove('active');
            }
        });

        tabPanes.forEach(pane => {
            if (pane.id === targetTabId) {
                pane.classList.add('active');
            } else {
                pane.classList.remove('active');
            }
        });
    };

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const target = item.getAttribute('data-tab');
            if (target) switchTab(target);
        });
    });

    // Quick links inside dashboard
    const quickContinueBtn = document.getElementById('quick-continue-btn');
    const gotoCoursesLink = document.getElementById('goto-courses-link');

    if (quickContinueBtn) {
        quickContinueBtn.addEventListener('click', (e) => {
            e.preventDefault();
            switchTab('tab-courses');
        });
    }

    if (gotoCoursesLink) {
        gotoCoursesLink.addEventListener('click', (e) => {
            e.preventDefault();
            switchTab('tab-courses');
        });
    }

    // --------------------------------------------------
    // 3. Course Search Filter
    // --------------------------------------------------
    const courseSearchInput = document.getElementById('course-search');
    const courseCards = document.querySelectorAll('.course-card-full');

    if (courseSearchInput && courseCards.length > 0) {
        courseSearchInput.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase().trim();
            courseCards.forEach(card => {
                const text = card.textContent.toLowerCase();
                if (text.includes(term)) {
                    card.style.display = 'flex';
                } else {
                    card.style.display = 'none';
                }
            });
        });
    }

    // --------------------------------------------------
    // 4. Logout Action
    // --------------------------------------------------
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            if (confirm('Are you sure you want to log out of MedCode Dashboard?')) {
                sessionStorage.removeItem('medicodeToken');
                sessionStorage.removeItem('medicodeUser');
                window.location.href = 'login.html';
            }
        });
    }

    // --------------------------------------------------
    // 5. Profile Settings Form Handler
    // --------------------------------------------------
    const settingsForm = document.getElementById('settings-form');
    if (settingsForm) {
        settingsForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const newName = document.getElementById('set-name').value.trim();
            if (newName) {
                sessionStorage.setItem('medicodeUser', JSON.stringify({ name: newName }));
                if (userDisplayName) userDisplayName.textContent = newName;
                if (sidebarUserName) sidebarUserName.textContent = newName;
                if (welcomeName) welcomeName.textContent = newName;
            }
            alert('Profile settings updated successfully!');
        });
    }

    // --------------------------------------------------
    // 6. Start Quiz Handler
    // --------------------------------------------------
    const startQuizBtn = document.getElementById('start-new-quiz-btn');
    if (startQuizBtn) {
        startQuizBtn.addEventListener('click', () => {
            alert('Starting CPC Practice Quiz #5 (20 Questions - Timed 25 Mins). Good luck!');
        });
    }
});
