/**
 * Hardening: job details people with lower roles can edit, and plugin files
 * opened directly.
 */
const { test, expect, uid, expectNoPhpErrors } = require( '../fixtures' );

const GOOGLE_MAP = 'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d1!2d90.4!3d23.8';

test.describe( 'Security', () => {
	test( 'job pages only show Google Maps embeds', async ( { page, jobPress } ) => {
		const job = await jobPress.createJob( { title: `Map Job ${ uid() }` } );
		const map = page.locator( '.jp-job-location-googlemap iframe' );

		await jobPress.setJobDetails( job, {
			google_map_iframe: `<iframe src="${ GOOGLE_MAP }" width="600" height="450" style="border:0;" allowfullscreen="" loading="lazy"></iframe>`,
		} );
		await page.goto( job.link );
		await expect( map ).toHaveAttribute( 'src', GOOGLE_MAP );
		// The iframe is rebuilt, so only its URL is kept from what was entered.
		await expect( map ).not.toHaveAttribute( 'style', /./ );
		await expectNoPhpErrors( page );

		// A full-page iframe of another site, e.g. a fake login page.
		await jobPress.setJobDetails( job, {
			google_map_iframe:
				'<iframe src="https://evil.example/login" style="position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:99999"></iframe>',
		} );
		await page.goto( job.link );
		await expect( page.locator( '.jp-single-wrapper' ) ).toBeVisible();
		await expect( page.locator( '.jp-single-wrapper iframe' ) ).toHaveCount( 0 );
		await expect( page.locator( '.jp-job-location-googlemap' ) ).toHaveCount( 0 );
	} );

	test( 'password-protected jobs show their details after the password is entered', async ( { page, jobPress, requestUtils, browser } ) => {
		const title = `Protected Job ${ uid() }`;
		const job = await jobPress.createJob( { title, content: 'Protected description.' } );
		await jobPress.setJobDetails( job, {
			jobpress_location: 'Protected Location',
			jobpress_salary: 'Protected Salary',
			jobpress_experience: 'Protected Experience',
			jobpress_vacancy: '7654321',
		} );
		await requestUtils.rest( {
			method: 'POST',
			path: `/wp/v2/jobpress/${ job.id }`,
			data: { password: 'open-sesame' },
		} );
		const designs = [ 1, 2, 3, 4, 5 ];
		const listingPage = await jobPress.createPage(
			`Protected Listing ${ uid() }`,
			designs
				.map( ( design ) => `[jobpress design="${ design }" include="${ job.id }" show_location="yes" show_experience="yes" show_vacancy="yes"]` )
				.join( '\n\n' )
		);

		// A visitor who isn't signed in.
		const context = await browser.newContext( { storageState: undefined } );
		const visitor = await context.newPage();
		try {
			await visitor.goto( job.link );
			await expect( visitor.locator( '.jp-job-title' ) ).toContainText( title );
			await expect( visitor.locator( '.jp-job-description input[type="password"]' ) ).toBeVisible();
			await expect( visitor.locator( '.jp-sidebar, .jp-job-apply-form, .jp-job-location-googlemap' ) ).toHaveCount( 0 );
			expect( await visitor.content() ).not.toMatch( /Protected (description|Location|Salary|Experience)|7654321/ );
			await expectNoPhpErrors( visitor );

			// Listings still link to the job, without its details.
			await visitor.goto( listingPage.link );
			await expect( visitor.locator( '.jp-listing__job-title', { hasText: title } ) ).toHaveCount( designs.length );
			expect( await visitor.content() ).not.toMatch( /Protected (Location|Experience)|7654321/ );
			await expectNoPhpErrors( visitor );

			await visitor.goto( job.link );
			await visitor.locator( '.jp-job-description input[type="password"]' ).fill( 'open-sesame' );
			await visitor.locator( '.jp-job-description input[type="submit"]' ).click();
			await expect( visitor.locator( '.jp-job-description' ) ).toContainText( 'Protected description.' );
			await expect( visitor.locator( '.jp-summary' ) ).toContainText( 'Protected Salary' );
			await expect( visitor.locator( '.jp-summary' ) ).toContainText( 'Protected Location' );
			await expect( visitor.locator( '.jp-job-apply-form' ) ).toBeVisible();

			await visitor.goto( listingPage.link );
			expect( await visitor.content() ).toMatch( /Protected Location/ );
		} finally {
			await context.close();
		}
	} );

	test( 'plugin files print nothing when opened directly', async ( { page, jobPress } ) => {
		const listingPage = await jobPress.createPage( `Direct ${ uid() }`, '[jobpress]' );
		await page.goto( listingPage.link );
		const stylesheet = await page.locator( 'link#jobpress-common-css' ).getAttribute( 'href' );
		const pluginUrl = stylesheet.slice( 0, stylesheet.indexOf( 'assets/' ) );

		for ( const file of [
			'templates/single-jobpress.php',
			'templates/archive-jobpress.php',
			'templates/task-pages/settings.php',
			'templates/task-pages/appearance-settings.php',
			'templates/task-pages/shortcodes-settings.php',
			'templates/task-pages/nav.php',
		] ) {
			const response = await page.request.get( pluginUrl + file );
			// Without the ABSPATH check, PHP errors would show the server path.
			expect( await response.text(), file ).toBe( '' );
		}
	} );
} );
