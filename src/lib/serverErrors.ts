import i18n from '../i18n'
import type en from '../i18n/locales/en.json'

type ServerErrorKey = keyof (typeof en)['serverErrors']

/**
 * The database raises its rule violations in English (e.g., from
 * submit_report or cast_vote). Known messages are shown in the user's
 * language; anything else is shown as received.
 */
const PATTERNS: [RegExp, ServerErrorKey][] = [
  [/ID verification is required/i, 'verificationRequired'],
  [/outside the Municipality of Cuenca/i, 'outsideCuenca'],
  [/Too many reports in the last hour/i, 'rateLimited'],
  [/cannot vote on your own report/i, 'ownReportVote'],
  [/Voting is closed/i, 'votingClosed'],
  [/only reports in your barangay or the barangays you follow/i, 'voteBarangay'],
  [/Sign in to submit a report|JWT expired/i, 'signInRequired'],
  [/at most 3 photos/i, 'tooManyPhotos'],
  [/at least one category|needs at least one category/i, 'chooseCategory'],
  [/at most 3 categories/i, 'tooManyCategories'],
  [/each category only once/i, 'duplicateCategory'],
  [/only Emergency categories/i, 'emergencyCategoriesOnly'],
  [/only Community Issue categories/i, 'communityCategoriesOnly'],
  [/at most 1 video/i, 'tooManyVideos'],
  [/Route the report to an office first/i, 'routeFirst'],
  [/A note is required/i, 'noteRequired'],
  [/Choose an active office/i, 'activeOffice'],
  [/does not handle this type of report/i, 'officeWrongType'],
  [/Choose the other report type/i, 'otherReportType'],
  [/Closed reports cannot be reclassified/i, 'reclassifyClosed'],
  [/before reclassifying it/i, 'reclassifyActiveRoutes'],
  [/reason must be at most 500 characters|reason is too long/i, 'reasonTooLong'],
  [/already assigned to this office/i, 'alreadyAssigned'],
  [/Closed reports cannot be routed/i, 'closedReport'],
  [/Accept the updated privacy notice/i, 'consentRequired'],
  [/alerts for your own barangay/i, 'ownBarangay'],
  [/at most 5 barangays/i, 'followLimit'],
  [/Choose at least one office/i, 'chooseOffice'],
  [/A reason is required/i, 'reasonRequired'],
  [/can be removed only before/i, 'removeOnlyNew'],
  [/not routed to your office/i, 'notYourOffice'],
  [/Cannot change the review/i, 'reviewTransition'],
  [/when work on the project starts/i, 'projectNotStarted'],
  [/not open for ratings/i, 'projectNotOpen'],
  [/at most 10 photos/i, 'projectPhotoLimit'],
  [/poll_votes_pkey/i, 'alreadyVoted'],
  [/already has votes/i, 'pollLocked'],
  [/poll is not open yet/i, 'pollNotOpenYet'],
  [/This poll is closed/i, 'pollClosed'],
  [/not open for voting/i, 'pollNotOpen'],
  [/not for your barangay/i, 'pollNotForBarangay'],
  [/2 to 6 options/i, 'pollOptionCount'],
  [/option must be different/i, 'pollOptionsDistinct'],
  [/Results appear after you vote/i, 'pollResultsHidden'],
  [/has not opened yet/i, 'pollNotOpenedYet'],
  [/up to 5 suggestions a day/i, 'suggestionLimit'],
  [/Only residents can submit an ID/i, 'idResidentsOnly'],
  [/account is already verified/i, 'idAlreadyVerified'],
  [/ID is already being reviewed/i, 'idPending'],
  [/Choose a valid ID type/i, 'idType'],
  [/front of your ID is required/i, 'idFrontRequired'],
  [/different photos for the front and back/i, 'idSamePhoto'],
  [/ID photo was not uploaded/i, 'idUploadMissing'],
  [/new photos of your ID for each request/i, 'idReusedPhoto'],
  [/verification was already reviewed/i, 'idAlreadyReviewed'],
  [/review your own verification/i, 'idOwnReview'],
  [/Image deleted after review/i, 'idImageDeleted'],
  [/office still has open reports/i, 'officeOpenReports'],
  [/office name must be 2 to 120/i, 'officeName'],
  [/Another office already has this name/i, 'officeNameTaken'],
  [/Enter the hotline as a phone number/i, 'hotlineFormat'],
  [/contact information must be at most 500/i, 'contactInfoLength'],
  [/contact name must be 2 to 120/i, 'contactName'],
  [/Choose a category for the contact/i, 'contactCategory'],
  [/Enter the phone number with 3 to 40/i, 'contactPhone'],
  [/address must be at most 300/i, 'contactAddress'],
  [/order must be a whole number from 0 to 999/i, 'sortOrderRange'],
  [/^Office not found/i, 'officeNotFound'],
  [/^Contact not found/i, 'contactNotFound'],
  [/permission denied|row-level security|Only admins/i, 'notAllowed'],
  // PostgREST cannot find a table (PGRST205) or function (PGRST202): the
  // database is missing a migration.
  [/schema cache|PGRST20[25]/i, 'notSetUp'],
]

export function translateServerError(message: string): string {
  for (const [pattern, key] of PATTERNS) {
    if (pattern.test(message)) return i18n.t(`serverErrors.${key}`)
  }
  return message
}
