module.exports = {
  ci: {
    collect: {
      // URL to test
      url: ['/', '/studios', '/auth/signup', '/auth/signin', '/help'].map(path => 'http://localhost:4000' + path),
      
      // Number of runs per URL
      numberOfRuns: 3,
      
      // Settings for the Chrome browser
      settings: {
        // Collect performance, accessibility, best practices, and SEO
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      },
    },
    
    assert: {
      // Set minimal thresholds to prevent "No assertions" error
      assertions: {
        'categories:performance': ['warn', { minScore: 0.75 }],
        'categories:accessibility': ['warn', { minScore: 0.9 }],
        'categories:best-practices': ['warn', { minScore: 0.9 }],
        'categories:seo': ['warn', { minScore: 0.9 }],
      },
    },
    
    upload: {
      target: 'filesystem',
      outputDir: '.lighthouseci/reports',
    },
  },
};
