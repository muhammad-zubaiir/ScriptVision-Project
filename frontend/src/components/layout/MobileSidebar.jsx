import SidebarContent from './SidebarContent'

/**
 * Mobile drawer (Bootstrap Offcanvas), opened by the hamburger in
 * Navbar. Closes automatically whenever any link inside it is
 * clicked, so navigation never leaves the drawer hanging open.
 */
function MobileSidebar() {
  const closeIfLinkClicked = (event) => {
    if (!event.target.closest('a')) return

    // Hide via Bootstrap's own command queue on the element —
    // equivalent to clicking its close button. Works whether the
    // drawer was opened by data attributes or by API, and never
    // races the navigation itself.
    const element = document.getElementById('sv-mobile-sidebar')
    window.bootstrap?.Offcanvas?.getOrCreateInstance(element)?.hide()
  }

  return (
    <div
      className="offcanvas offcanvas-start sv-mobile-offcanvas"
      tabIndex={-1}
      id="sv-mobile-sidebar"
      aria-label="Site navigation"
    >
      <div
        className="offcanvas-body d-flex flex-column p-3"
        onClick={closeIfLinkClicked}
      >
        <SidebarContent mobile />
      </div>
    </div>
  )
}

export default MobileSidebar